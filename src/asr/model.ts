import { Tensor, InferenceSession as Session, env } from 'onnxruntime-web'
import { Reader } from 'protobufjs/minimal.js'
import { context, Search, lexicon } from './decode'
import { fbank } from './fbank'

// ONNX ModelProto.metadata_props (field 14). Skip weights without decoding the graph.
function metadata(bytes: Uint8Array) {
  const r = Reader.create(bytes),
    props: Record<string, number> = {}
  while (r.pos < r.len) {
    const tag = r.uint32()
    if (tag >>> 3 !== 14) {
      r.skipType(tag & 7)
      continue
    }
    const item = Reader.create(r.bytes())
    let name = '',
      value = ''
    while (item.pos < item.len) {
      const field = item.uint32()
      if (field === 10) name = item.string()
      else if (field === 18) value = item.string()
      else item.skipType(field & 7)
    }
    props[name] = Number(value)
  }
  return props
}
export function configure(wasm?: ArrayBuffer, mjs?: string) {
  env.wasm.numThreads = globalThis.crossOriginIsolated ? Math.min(3, navigator.hardwareConcurrency) : 1
  if (mjs) env.wasm.wasmPaths = { mjs }
  if (wasm) env.wasm.wasmBinary = wasm
}
export async function createModel(
  [encoder, decoder, joiner]: Uint8Array[],
  tokens: string,
  words: Map<string, string[]>,
  extra: string[] = [],
) {
  const { T, decode_chunk_len: stride } = metadata(encoder)
  const { context_size, vocab_size: vocab } = metadata(decoder)
  const { joiner_dim: dim } = metadata(joiner)
  if (!stride || !T || context_size !== 2 || !dim || !vocab) throw Error('模型格式不匹配')
  const [enc, dec, join] = await Promise.all(
    [encoder, decoder, joiner].map((b) => Session.create(b, { executionProviders: ['wasm'] })),
  )
  const lex = lexicon(tokens, words, extra)
  const cache = new Map<number, Float32Array>()
  async function predict(histories: number[][]) {
    const missing = histories.filter((h) => !cache.has(context(h)))
    if (!missing.length) return
    const y = new Tensor('int64', BigInt64Array.from(missing.flat(), BigInt), [missing.length, 2])
    const out = (await dec.run({ y })).decoder_out.data as Float32Array
    missing.forEach((h, i) => cache.set(context(h), out.slice(i * dim, (i + 1) * dim)))
  }
  const fixed = new Search(lex, words).histories
  await predict(fixed)
  const fixedRows = new Map(fixed.map((h, i) => [context(h), i]))
  const capacity = fixed.length + 24
  const d = new Float32Array(capacity * dim),
    e = new Float32Array(d.length)
  fixed.forEach((h, i) => d.set(cache.get(context(h))!, i * dim))
  async function step(search: Search, frame: Float32Array) {
    const extra = search.beamHistories.filter((h) => !fixedRows.has(context(h)))
    await predict(extra)
    const more = new Map<number, number>()
    extra.forEach((h, i) => {
      more.set(context(h), fixed.length + i)
      d.set(cache.get(context(h))!, (fixed.length + i) * dim)
    })
    const n = fixed.length + extra.length
    e.set(frame)
    for (let i = 1; i < n; i *= 2) e.copyWithin(i * dim, 0, Math.min(i, n - i) * dim)
    const tensor = (a: Float32Array) => new Tensor('float32', a.subarray(0, n * dim), [n, dim])
    const logits = (await join.run({ encoder_out: tensor(e), decoder_out: tensor(d) })).logit
      .data as Float32Array
    const rows = new Map<number, Float32Array>()
    search.step((h) => {
      const id = context(h),
        idx = fixedRows.get(id) ?? more.get(id)!
      const old = rows.get(idx)
      if (old) return old
      const a = logits.subarray(idx * vocab, (idx + 1) * vocab)
      let max = a[0]
      for (let i = 72; i < vocab; i++) if (a[i] > max) max = a[i]
      let sum = Math.exp(a[0] - max)
      for (let i = 72; i < vocab; i++) sum += Math.exp(a[i] - max)
      const z = max + Math.log(sum)
      a[0] -= z
      for (let i = 72; i < vocab; i++) a[i] -= z
      rows.set(idx, a)
      return a
    })
  }
  function stream() {
    let search = new Search(lex, words)
    const state: Record<string, Tensor> = {}
    for (const input of enc.inputMetadata.slice(1)) {
      if (!input.isTensor) throw Error('缓存格式不匹配')
      const shape = input.shape.map((x) => (typeof x === 'number' ? x : 1))
      const count = shape.reduce((a, b) => a * b, 1)
      state[input.name] =
        input.type === 'int64'
          ? new Tensor('int64', new BigInt64Array(count), shape)
          : new Tensor('float32', new Float32Array(count), shape)
    }
    let samples = new Float32Array(0),
      left = 0
    async function push(x: Float32Array, finish = false) {
      const next = new Float32Array(samples.length + x.length + (finish ? 6400 : 0))
      next.set(samples)
      next.set(x, samples.length)
      samples = next
      // Keep one frame of real left context for the non-snipping Povey window.
      while (
        samples.length >= (T + left) * 160 + 120 ||
        (finish && samples.length > (left + T - stride) * 160)
      ) {
        const audio = new Float32Array((T + left) * 160 + 120)
        audio.set(samples.subarray(0, audio.length))
        const features = fbank(audio).data.subarray(left * 80, (T + left) * 80)
        const out = await enc.run({ ...state, x: new Tensor('float32', features, [1, T, 80]) })
        for (const name in state) state[name] = out['new_' + name]
        const data = out.encoder_out.data as Float32Array
        for (let i = 0; i < data.length; i += dim) await step(search, data.subarray(i, i + dim))
        samples = samples.slice((stride + left - 1) * 160)
        left = 1
      }
    }
    async function peek() {
      // 补静音只作用于副本，继续拼读时仍从原来的缓存和未处理帧接着算。
      const saved = { search, state: { ...state }, samples, left }
      search = search.fork()
      try {
        await push(new Float32Array(), true)
        return { result: search.result(), parts: search.parts }
      } finally {
        search = saved.search
        Object.assign(state, saved.state)
        samples = saved.samples
        left = saved.left
      }
    }
    return { push, peek, result: () => search.result() }
  }
  await stream().push(new Float32Array(T * 160 + 120))
  return stream
}
