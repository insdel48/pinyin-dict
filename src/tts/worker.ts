import { download } from '../asr/download'
import { Voice, initSync } from './dict_voice.js'
import { synth, unpack } from './synth'

declare const __VOICE_FILES__: Record<string, string>
const files = ['tts/voice.wasm', 'tts/trunk.gguf', 'tts/suqing.gguf']
let voice: Voice, rows: Uint8Array[]
async function load(root: string) {
  const cache = await caches.open('speech-sha256')
  const get = (path: string) => download({ url: root + path, sha256: __VOICE_FILES__[path] }, cache, () => {})
  const [wasm, trunk, film, data] = await Promise.all([
    ...files.map(get),
    fetch(root + 'data/speech.bin').then((r) => {
      if (!r.ok) throw Error(r.url)
      return r.arrayBuffer()
    }),
  ])
  initSync({ module: wasm })
  voice = new Voice(new Uint8Array(trunk), new Uint8Array(film))
  rows = unpack(new Uint8Array(data))
  const keep = new Set(files.map((p) => root + p + '?sha256=' + __VOICE_FILES__[p]))
  await cache
    .keys()
    .then((keys) =>
      Promise.all(
        keys
          .filter(
            (r) =>
              (r.url.startsWith(root + 'tts/') || r.url.startsWith(root + 'data/speech.bin')) &&
              !keep.has(r.url),
          )
          .map((r) => cache.delete(r)),
      ),
    )
    .catch(() => {})
  postMessage({ ready: true })
}
self.onmessage = ({ data }) => {
  if (data.root) return void load(data.root).catch(() => postMessage({ failed: true }))
  const id: number = data.id
  for (const audio of synth(voice, rows[id])) self.postMessage({ id, audio }, { transfer: [audio.buffer] })
  postMessage({ id, done: true })
}
