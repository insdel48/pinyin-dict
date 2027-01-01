import { recognizer, unpack, type Ink } from './recognize'

let search: ReturnType<typeof recognizer>
self.onmessage = ({ data }: MessageEvent<ArrayBuffer | { id: number; ink: Ink }>) => {
  if (data instanceof ArrayBuffer) {
    search = recognizer(unpack(new Uint8Array(data)))
    return
  }
  self.postMessage({ id: data.id, choices: search(data.ink) })
}
