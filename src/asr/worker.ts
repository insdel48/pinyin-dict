import glue from '../../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.mjs?url'
import binary from '../../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm?url'
import { configure, createModel } from './model'
import { wordIndex, type Dict } from '../data/keys'
type Factory = Awaited<ReturnType<typeof createModel>>
let factory: Factory, stream: ReturnType<Factory>
async function init(url: string) {
  const paths = [
    'model/encoder.onnx',
    'model/decoder.onnx',
    'model/joiner.onnx',
    'model/tokens.txt',
    binary,
  ]
  const dict: Dict = await (await fetch(url + 'data/dict.json')).json()
  const fractions = paths.map(() => 0)
  const files = await Promise.all(
    paths.map(async (path, i) => {
      const r = await fetch(i === 4 ? path : url + path)
      if (!r.ok || !r.body) throw Error(path)
      const reader = r.body.getReader(),
        chunks: Uint8Array<ArrayBuffer>[] = []
      let received = 0
      for (;;) {
        const { value, done } = await reader.read()
        if (done) break
        chunks.push(value)
        received += value.length
        fractions[i] = Math.min(1, received / (Number(r.headers.get('Content-Length')) || Infinity))
        postMessage({ progress: fractions.reduce((a, b) => a + b) * 0.18 })
      }
      fractions[i] = 1
      return new Blob(chunks).arrayBuffer()
    }),
  )
  configure(files[4], new URL(glue, url).href)
  postMessage({ progress: 0.92 })
  factory = await createModel(
    files.slice(0, 3).map((b) => new Uint8Array(b)),
    new TextDecoder().decode(files[3]),
    wordIndex(dict),
    Object.keys(dict.syllables),
  )
  postMessage({ progress: 1 })
}
let queue = Promise.resolve()
self.onmessage = ({ data }) => {
  queue = queue
    .then(async () => {
      if (data.url) return init(data.url)
      if (data.begin) stream = factory()
      if (data.pcm) await stream.push(data.pcm)
      if (data.peek) postMessage({ id: data.id, revision: data.revision, ...(await stream.peek()) })
      if (data.end) {
        await stream.push(new Float32Array(), true)
        postMessage({ id: data.id, result: stream.result() })
      }
    })
    .catch((e) => postMessage({ error: String(e) }))
}
