import glue from '../../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.mjs?url'
import { download } from './download'
import syllable from './syllable.onnx?url'
import assets from './files.json'
import { configure, createModel } from './model'
import { wordIndex, type Dict } from '../data/keys'
type Factory = Awaited<ReturnType<typeof createModel>>
let factory: Factory, stream: ReturnType<Factory>
async function init(url: string, dictionary?: { words: Map<string, string[]>; keys: string[] }) {
  if (!dictionary) {
    const dict: Dict = await (await fetch(url + 'data/dict.json')).json()
    dictionary = { words: wordIndex(dict), keys: Object.keys(dict.syllables) }
  }
  const cache = await caches.open('speech-sha256')
  const received = new Map<string, number>()
  const total = Object.values(assets).reduce((n, a) => n + a.size, 0)
  let downloading = false
  const get = (asset: (typeof assets)[keyof typeof assets]) =>
    download(asset, cache, (n, network) => {
      downloading ||= network
      received.set(asset.url, n)
      postMessage({
        downloading,
        progress: Math.min(0.9, ([...received.values()].reduce((a, b) => a + b, 0) / total) * 0.9),
      })
    })
  const [encoder, decoder, joiner, tokens, engine, single] = await Promise.all([
    get(assets['encoder.onnx']),
    get(assets['decoder.onnx']),
    get(assets['joiner.onnx']),
    get(assets['tokens.txt']),
    get(assets['engine.wasm']),
    fetch(new URL(syllable, url)).then((r) => {
      if (!r.ok) throw Error(syllable)
      return r.arrayBuffer()
    }),
  ])
  configure(engine, new URL(glue, url).href)
  postMessage({ progress: 0.92 })
  factory = await createModel(
    [encoder, decoder, joiner, single].map((b) => new Uint8Array(b)),
    new TextDecoder().decode(tokens),
    dictionary.words,
    dictionary.keys,
  )
  postMessage({ progress: 1 })
}
let queue = Promise.resolve()
self.onmessage = ({ data }) => {
  queue = queue
    .then(async () => {
      if (data.url) return init(data.url, data.dictionary)
      if (data.begin) stream = factory()
      if (data.pcm) await stream.push(data.pcm)
      // 停下来了，可刚才没认出音（碰了一下桌子、咳嗽），接着听。
      if (data.pause && 'silent' in (await stream.result())) return postMessage({ id: data.id, again: true })
      if (data.pause || data.end) {
        await stream.push(new Float32Array(), true)
        postMessage({ id: data.id, result: await stream.result() })
      }
    })
    .catch((e) => postMessage({ error: String(e) }))
}
