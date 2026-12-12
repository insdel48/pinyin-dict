declare global {
  interface Window {
    interacted: boolean
    preloads: Map<string, Promise<Response | null>>
  }
}
const root = new URL(import.meta.env.BASE_URL, location.href)
export async function firstFetch(path: string) {
  const url = new URL(path, root).href
  const response = await window.preloads.get(url)
  if (response) return response.clone()
  const retry = await fetch(url)
  if (!retry.ok) throw Error(url)
  return retry
}

// 同源页面与安装中的 SW 不共享 preload 缓存。先交接响应，安装时按构建哈希核对。
async function stage() {
  const cache = await caches.open('pinyin-startup')
  await Promise.all(
    [...window.preloads].map(async ([url, pending]) => {
      const response = await pending
      if (response) await cache.put(url, response.clone())
    }),
  )
}

export function connect(busy: () => boolean, ready: () => boolean) {
  if (!import.meta.env.PROD || !navigator.serviceWorker) return () => {}
  const sw = navigator.serviceWorker
  let controlled = !!sw.controller
  const resume = () => {
    if (ready() && navigator.onLine) sw.controller?.postMessage('fill')
  }
  const pause = () => sw.controller?.postMessage('pause')
  addEventListener('pagehide', pause)
  addEventListener('offline', pause)
  addEventListener('online', resume)
  addEventListener('pageshow', resume)
  sw.addEventListener('controllerchange', () => {
    if (!sw.controller) return
    const first = !controlled
    controlled = true
    if (!window.interacted && !busy() && (!first || window.crossOriginIsolated === false)) {
      location.reload()
      return
    }
    resume()
  })
  async function register() {
    if (!controlled) await stage().catch(() => {})
    const reg = await sw.register(new URL('sw.js', root), { updateViaCache: 'none' })
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && navigator.onLine) void reg.update().catch(() => {})
    })
  }
  void register().catch(console.error)
  return resume
}
