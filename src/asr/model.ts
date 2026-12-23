import { Tensor, InferenceSession as Session, env } from 'onnxruntime-web'
import { Reader } from 'protobufjs/minimal.js'
import { context, Search, lexicon } from './decode'
import { fbank } from './fbank'
import { base, initial } from '../data/keys'

// ONNX ModelProto.metadata_props (field 14). Skip weights without decoding the graph.
function metadata(bytes: Uint8Array) {
  const r = Reader.create(bytes),
    props: Record<string, string> = {}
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
    props[name] = value
  }
  return props
}
const text = (bytes: Uint8Array, name: string) => metadata(bytes)[name]
const number = (bytes: Uint8Array, name: string) => Number(text(bytes, name))
export function configure(wasm?: ArrayBuffer, mjs?: string) {
  env.wasm.numThreads = globalThis.crossOriginIsolated ? Math.min(3, navigator.hardwareConcurrency) : 1
  if (mjs) env.wasm.wasmPaths = { mjs }
  if (wasm) env.wasm.wasmBinary = wasm
}
export async function createModel(
  [encoder, decoder, joiner, syllable]: Uint8Array[],
  tokens: string,
  words: Map<string, string[]>,
  extra: string[] = [],
) {
  const T = number(encoder, 'T'),
    stride = number(encoder, 'decode_chunk_len'),
    vocab = number(decoder, 'vocab_size'),
    dim = number(joiner, 'joiner_dim')
  if (!stride || !T || number(decoder, 'context_size') !== 2 || !dim || !vocab) throw Error('模型格式不匹配')
  const [enc, dec, join, syl] = await Promise.all(
    [encoder, decoder, joiner, syllable].map((b) => Session.create(b, { executionProviders: ['wasm'] })),
  )
  const lex = lexicon(tokens, words, extra)
  // 声母、韵母、声调各自打分，一个音的分是三样相加。
  const classes: string[][] = JSON.parse(text(syllable, 'classes'))
  const at = classes.map((c, i) => new Map(c.map((x, j) => [x, j + classes.slice(0, i).flat().length])))
  const places = [...lex.keys()].flatMap((key) => {
    const head = initial(key)
    const ids = [head, base(key).slice(head.length), key.at(-1)!].map((x, i) => at[i].get(x))
    return ids.includes(undefined) ? [] : [[key, ids as number[]] as const]
  })
  async function rate(frames: Float32Array[]) {
    const x = new Float32Array(frames.length * dim)
    frames.forEach((f, i) => x.set(f, i * dim))
    const y = (await syl.run({ x: new Tensor('float32', x, [1, frames.length, dim]) })).y.data as Float32Array
    return new Map(places.map(([key, ids]) => [key, ids.reduce((s, i) => s + y[i], 0)]))
  }
  const cache = new Map<number, Float32Array>()
  async function predict(histories: number[][]) {
    const missing = histories.filter((h) => !cache.has(context(h)))
    if (!missing.length) return
    const y = new Tensor('int64', BigInt64Array.from(missing.flat(), BigInt), [missing.length, 2])
    const out = (await dec.run({ y })).decoder_out.data as Float32Array
    missing.forEach((h, i) => cache.set(context(h), out.slice(i * dim, (i + 1) * dim)))
  }
  async function step(search: Search, frame: Float32Array) {
    const live = search.histories
    await predict(live)
    const n = live.length,
      d = new Float32Array(n * dim),
      e = new Float32Array(n * dim)
    live.forEach((h, i) => {
      d.set(cache.get(context(h))!, i * dim)
      e.set(frame, i * dim)
    })
    const logits = (
      await join.run({
        encoder_out: new Tensor('float32', e, [n, dim]),
        decoder_out: new Tensor('float32', d, [n, dim]),
      })
    ).logit.data as Float32Array
    const rows = new Map<number, Float32Array>()
    live.forEach((h, i) => {
      const a = logits.subarray(i * vocab, (i + 1) * vocab)
      let max = a[0]
      for (let j = 72; j < vocab; j++) if (a[j] > max) max = a[j]
      let sum = Math.exp(a[0] - max)
      for (let j = 72; j < vocab; j++) sum += Math.exp(a[j] - max)
      const z = max + Math.log(sum)
      a[0] -= z
      for (let j = 72; j < vocab; j++) a[j] -= z
      rows.set(context(h), a)
    })
    search.step((h) => rows.get(context(h))!)
  }
  function stream() {
    const search = new Search(lex, words)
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
    let frames: Float32Array[] = []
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
        for (let i = 0; i < data.length; i += dim) {
          await step(search, data.subarray(i, i + dim))
          frames.push(data.slice(i, i + dim))
          // 开口前只留半秒多，等多久才读都一样。
          if (search.idle) frames = frames.slice(-15)
        }
        samples = samples.slice((stride + left - 1) * 160)
        left = 1
      }
    }
    return { push, result: async () => search.result(frames.length ? await rate(frames) : undefined) }
  }
  await stream().push(new Float32Array(T * 160 + 120))
  return stream
}
