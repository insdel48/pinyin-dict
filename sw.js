const scope = self.registration.scope
const indexUrl = new URL('__precache__', scope).href
const shellCache = (name) => /^pinyin-[a-f0-9]{16}$/.test(name)
const mediaName = 'pinyin-media'
const startup = 'pinyin-startup'
const optional = (path) => /^(audio\/syl|pics)\//.test(path)
const media = (path) => optional(path) || /^audio\/word\//.test(path)
const pathOf = (req) =>
  decodeURI(new URL(req.url).pathname.slice(new URL(scope).pathname.length)).normalize()
async function manifest(cache) {
  const index = await cache.match(indexUrl)
  return index ? index.json() : {}
}

async function install() {
  const cache = await caches.open(version)
  const names = await caches.keys()
  const prior = names.find((name) => shellCache(name) && name !== version)
  const old = prior && (await caches.open(prior))
  const previous = old ? await manifest(old) : {}
  const shared = names.includes(startup) && (await caches.open(startup))
  const files = Object.keys(assets).filter((p) =>
    /^(index\.html|assets\/.+\.(?:m?js|css|wasm|onnx)|fonts\/.+\.woff2|data\/(?:(?:dict|audio|words)\.json|(?:strokes|speech)\.bin|ARPHICPL\.TXT)|icon[^/]*\.(?:png|svg)|manifest\.webmanifest)$/.test(
      p,
    ),
  )
  await Promise.all(
    files.map(async (path) => {
      let response = old && previous[path] === assets[path] && (await old.match(path))
      if (!response && shared) {
        const staged = await shared.match(path)
        if (staged) {
          const bytes = await staged.clone().arrayBuffer()
          const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
          const digest = Array.from(hash.slice(0, 8), (b) => b.toString(16).padStart(2, '0')).join('')
          if (digest === assets[path]) response = staged
        }
      }
      if (!response) response = await fetch(path, { cache: old ? 'reload' : 'force-cache' })
      if (!response.ok) throw Error(path)
      await cache.put(path, response)
    }),
  )
  await cache.put(indexUrl, new Response(JSON.stringify(assets)))
  await self.skipWaiting()
}
self.addEventListener('install', (event) => event.waitUntil(install()))

// 只在首次从旧版升级时搬移媒体。之后独立的媒体缓存原地保留，删掉变化或已移除的文件。
async function activate() {
  const cache = await caches.open(mediaName)
  const previous = await manifest(cache)
  for (const req of await cache.keys()) {
    if (req.url === indexUrl) continue
    const path = pathOf(req)
    if (!assets[path] || assets[path] !== previous[path]) await cache.delete(req)
  }
  for (const name of await caches.keys()) {
    if (!shellCache(name) || name === version) continue
    const old = await caches.open(name)
    const hashes = await manifest(old)
    for (const req of await old.keys()) {
      const path = pathOf(req)
      if (media(path) && assets[path] && hashes[path] === assets[path]) {
        const hit = await old.match(req)
        if (hit) await cache.put(req, hit)
      }
    }
    await caches.delete(name)
  }
  await cache.put(indexUrl, new Response(JSON.stringify(assets)))
  await caches.delete(startup)
  await self.clients.claim()
}
self.addEventListener('activate', (event) => event.waitUntil(activate()))

const pending = new Map()
const readers = new Set()
let filling,
  controller,
  foreground = 0
async function resource(cache, path, signal) {
  const hit = await cache.match(path)
  if (hit) return hit
  let task = pending.get(path)
  if (!task) {
    task = (async () => {
      // Range 请求也取完整音频，便于离线从头播放。
      const response = await fetch(path, {
        cache: 'no-cache',
        priority: signal ? 'low' : 'high',
        signal,
      })
      if (response.status === 200) await cache.put(path, response.clone()).catch(() => {})
      return response
    })().finally(() => pending.delete(path))
    pending.set(path, task)
  }
  return (await task).clone()
}
async function fill(signal) {
  const cache = await caches.open(mediaName)
  const stored = new Set((await cache.keys()).map(pathOf))
  const missing = Object.keys(assets).filter((p) => optional(p) && !stored.has(p))
  let i = 0
  async function next() {
    while (!signal.aborted && i < missing.length) {
      if (foreground) {
        await new Promise((resolve) => setTimeout(resolve, 100))
        continue
      }
      const path = missing[i++]
      try {
        await resource(cache, path, signal)
      } catch {
        if (signal.aborted || !self.navigator.onLine) return
      }
    }
  }
  await Promise.all([next(), next()])
}
self.addEventListener('message', (event) => {
  if (event.data === 'pause') {
    readers.delete(event.source.id)
    if (!readers.size) controller?.abort()
  } else if (event.data === 'fill') {
    readers.add(event.source.id)
    if (!filling || controller.signal.aborted) {
      const current = (controller = new AbortController())
      filling = fill(current.signal).finally(() => {
        if (controller === current) filling = undefined
      })
    }
    event.waitUntil(filling)
  }
})

self.addEventListener('fetch', (event) => {
  const req = event.request
  if (req.method !== 'GET' || !req.url.startsWith(scope)) return
  event.respondWith(
    (async () => {
      const path = pathOf(req)
      if (media(path)) {
        foreground++
        try {
          return await resource(await caches.open(mediaName), path)
        } finally {
          foreground--
        }
      }
      const cache = await caches.open(version)
      const key = req.mode === 'navigate' ? 'index.html' : req.url
      const response = (await cache.match(key, { ignoreSearch: true })) || (await fetch(req))
      const headers = new Headers(response.headers)
      headers.set('Cross-Origin-Embedder-Policy', 'require-corp')
      headers.set('Cross-Origin-Opener-Policy', 'same-origin')
      headers.set('Cross-Origin-Resource-Policy', 'same-origin')
      return new Response(response.body, { status: response.status, headers })
    })(),
  )
})
