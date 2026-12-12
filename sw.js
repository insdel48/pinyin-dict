const indexUrl = new URL('__precache__', self.registration.scope).href
// 识别文件由识别线程校验后写到独立缓存，不随页面更新清理。
const shellCache = (name) => /^pinyin-[a-f0-9]{16}$/.test(name)
const voice = /\/audio\/(word|exp)\//
self.addEventListener('install', (event) =>
  event.waitUntil(
    (async () => {
      const cache = await caches.open(version)
      const previous = await caches.match(indexUrl)
      const old = previous ? await previous.json() : {}
      const files = Object.keys(assets).filter((file) => !voice.test('/' + file))
      // 只迁移实际听过、内容未变化的词语和解释。
      const oldName = (await caches.keys()).find((name) => shellCache(name) && name !== version)
      if (oldName) {
        for (const req of await (await caches.open(oldName)).keys()) {
          if (!voice.test(req.url)) continue
          const path = decodeURI(req.url.slice(self.registration.scope.length)).normalize()
          if (assets[path] && assets[path] === old[path]) files.push(path)
        }
      }
      let i = 0
      await Promise.all(
        Array.from({ length: 6 }, async () => {
          while (i < files.length) {
            const file = files[i++]
            const req = new Request(file, { cache: 'reload' })
            const hit = old[file] === assets[file] && (await caches.match(req))
            if (hit) await cache.put(req, hit)
            else await cache.add(req)
          }
        }),
      )
      await cache.put(indexUrl, new Response(JSON.stringify(assets)))
      await self.skipWaiting()
    })(),
  ),
)
self.addEventListener('activate', (event) =>
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys())
        if (shellCache(name) && name !== version) await caches.delete(name)
      await self.clients.claim()
    })(),
  ),
)
self.addEventListener('fetch', (event) => {
  const req = event.request
  if (req.method !== 'GET' || !req.url.startsWith(self.registration.scope)) return
  event.respondWith(
    (async () => {
      const cache = await caches.open(version)
      const key = req.mode === 'navigate' ? 'index.html' : req.url
      let response = await cache.match(key, { ignoreSearch: true })
      if (!response && voice.test(req.url)) {
        // 音频元素会发 Range 请求，缓存完整文件，断网时才能从头重播。
        response = await fetch(req.url, { cache: 'no-cache' })
        if (response.status === 200) await cache.put(key, response.clone())
      }
      response ??= await fetch(req)
      const headers = new Headers(response.headers)
      headers.set('Cross-Origin-Embedder-Policy', 'require-corp')
      headers.set('Cross-Origin-Opener-Policy', 'same-origin')
      headers.set('Cross-Origin-Resource-Policy', 'same-origin')
      return new Response(response.body, { status: response.status, headers })
    })(),
  )
})
