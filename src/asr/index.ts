import { Endpoint } from './endpoint'
import capture from './rec.ts?worker&url'
import type { Result } from './decode'
let worker: Worker,
  loading: Promise<void> | undefined,
  id = 0
let current:
  | {
      preview: (rev: number, parts: string[], result: Result) => void
      stop: () => void
      resolve: (r: Result) => void
      reject: (e: Error) => void
    }
  | undefined
export function load(
  onProgress: (p: number, downloading: boolean) => void,
  dictionary?: { words: Map<string, string[]>; keys: string[] },
) {
  return (loading ??= new Promise<void>((resolve, reject) => {
    worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
    const fail = (e: Error) => {
      worker.terminate()
      loading = undefined
      current?.reject(e)
      current?.stop()
      current = undefined
      reject(e)
    }
    worker.onerror = (e) => fail(Error(e.message))
    worker.onmessage = ({ data }) => {
      if (data.error) return fail(Error(data.error))
      if (data.progress != null) {
        onProgress(data.progress, !!data.downloading)
        if (data.progress === 1) resolve()
      } else if (data.id === id) {
        if (data.revision !== undefined) return current?.preview(data.revision, data.parts, data.result)
        current?.resolve(data.result)
        current = undefined
      }
    }
    worker.postMessage({ dictionary, url: new URL(import.meta.env.BASE_URL, location.origin).href })
  }))
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) current?.stop()
})
window.addEventListener('pagehide', () => current?.stop())
type Hooks = {
  /** 麦克风真正开始收音。 */
  onOpen: () => void
  onLevel: (level: number) => void
  /** 不再收音，结果还要等一下。 */
  onThink: () => void
}
export function listen({ onOpen, onLevel, onThink }: Hooks) {
  current?.stop()
  current?.resolve({ silent: true })
  const session = ++id
  let stopped = false,
    stream: MediaStream | undefined,
    ctx: AudioContext | undefined,
    timer: number
  const endpoint = new Endpoint()
  let resolve!: (r: Result) => void, reject!: (e: Error) => void
  const result = new Promise<Result>((ok, no) => {
    resolve = ok
    reject = no
  })
  let cached: Result | undefined
  function stop() {
    if (stopped) return
    stopped = true
    window.clearTimeout(timer)
    stream?.getTracks().forEach((t) => t.stop())
    void ctx?.close()
    if (cached) resolve(cached)
    else if (endpoint.heard) {
      onThink()
      worker.postMessage({ end: true, id: session })
    } else resolve({ silent: true })
  }
  current = {
    stop,
    resolve,
    reject,
    preview(rev, parts, result) {
      if (!stopped && endpoint.preview(rev, parts)) cached = result
    },
  }
  async function start() {
    ctx = new AudioContext({ sampleRate: 16000 })
    void ctx.resume()
    // Android 的通话处理会压低童声，尤其容易吞掉开头的擦音。
    stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: true,
        channelCount: 1,
      },
    })
    if (stopped || document.hidden) {
      stream.getTracks().forEach((t) => t.stop())
      return stop()
    }
    await Promise.all([ctx.audioWorklet.addModule(capture), load(() => {})])
    if (stopped) return
    const node = new AudioWorkletNode(ctx, 'capture', { channelCount: 1, channelCountMode: 'explicit' })
    worker.postMessage({ begin: true })
    timer = window.setTimeout(stop, 6500)
    let open = false
    node.port.onmessage = ({ data: x }: { data: Float32Array }) => {
      if (stopped) return
      if (!open) {
        open = true
        onOpen()
      }
      const rms = Math.sqrt(x.reduce((a, b) => a + b * b, 0) / x.length)
      const revision = endpoint.revision
      const { level, done, peek } = endpoint.update(rms)
      if (revision !== endpoint.revision) cached = undefined
      onLevel(level)
      worker.postMessage({ pcm: x }, [x.buffer])
      if (peek) worker.postMessage({ peek: true, revision: endpoint.revision, id: session })
      if (done) stop()
    }
    ctx.createMediaStreamSource(stream).connect(node).connect(ctx.destination)
  }
  start().catch((e) => {
    reject(e)
    stop()
  })
  return { result, stop }
}
