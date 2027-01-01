import { still } from './still.mjs'
// 用真实 HTTP 服务切换 sw.js，避免路由模拟绕过浏览器自己的更新检查。
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import { resolve, extname } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { files } from './model-cache.mjs'
import { draw, ten, first, still } from './pen.mjs'
import { voice } from './voice.mjs'

const built = readFileSync('dist/sw.js', 'utf8')
const header = built.split('\n')[0]
const assets = JSON.parse(header.slice(header.indexOf('assets=') + 7, -1))
const optional = (p) => /^(audio\/syl|pics)\//.test(p)
const total = Object.keys(assets).filter(optional).length
// git show 7476f69:sw.js，保留当前线上脚本供后续浅克隆的 CI 重放。
const old = header + '\n' + readFileSync('tests/fixtures/sw-v4.js', 'utf8')
const types = {
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.html': 'text/html',
  '.json': 'application/json',
  '.woff2': 'font/woff2',
  '.mp3': 'audio/mpeg',
  '.webp': 'image/webp',
}
let holdVoice,failVoice=false
let disconnected = false,
  script = built,
  delay = false,
  limit = 0,
  fail = '',
  running = 0,
  max = 0
const requests = []
const held = new Set()
const server = createServer(async (req, res) => {
  if (disconnected) {
    req.socket.destroy()
    return
  }
  const p = decodeURIComponent(req.url.split('?')[0]).replace(/^\/pinyin-dict\//, '') || 'index.html'
  if (p === 'probe') {
    res.setHeader('Content-Type', 'text/html')
    res.end('<title>probe</title>')
    return
  }
  if (!Object.hasOwn(assets, p) && p !== 'sw.js') {
    res.writeHead(404).end()
    return
  }
  requests.push(p)
  if(p==='tts/trunk.gguf'){
    await holdVoice
    if(failVoice){res.writeHead(503).end();return}
  }
  if (delay && p === 'data/dict.json') await sleep(5000)
  if (optional(p)) {
    running++
    if (p !== 'audio/syl/shi1.mp3') max = Math.max(max, running)
    res.once('close', () => {
      running--
      held.delete(res)
    })
    if (p === fail) {
      res.writeHead(500).end()
      return
    }
    if (limit <= 0) {
      held.add(res)
      return
    }
    limit--
  }
  res.setHeader('Content-Type', types[extname(p)] || 'application/octet-stream')
  res.setHeader('Cache-Control', 'no-store')
  res.end(p === 'sw.js' ? script : readFileSync('dist/' + p))
})
await new Promise((done) => server.listen(0, '127.0.0.1', done))
const url = 'http://127.0.0.1:' + server.address().port + '/pinyin-dict/'
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM,
  args: [
    '--use-fake-device-for-media-stream',
    '--use-fake-ui-for-media-stream',
    '--use-file-for-fake-audio-capture=' + voice,
  ],
})
async function session() {
  const ctx = await browser.newContext({ viewport: { width: 1152, height: 620 } })
  for (const [name, { url }] of Object.entries(files))
    await ctx.route(url, (r) =>
      r.fulfill({
        path: 'node_modules/.cache/model/' + name,
        headers: { 'Access-Control-Allow-Origin': '*' },
      }),
    )
  return ctx
}
const media = (page) =>
  page.evaluate(async () =>
    (await (await caches.open('pinyin-media')).keys())
      .map((r) => decodeURI(r.url).split('/pinyin-dict/')[1])
      .filter((p) => /^(audio\/syl|pics)\//.test(p)),
  )
async function until(fn, timeout = 15000) {
  const end = Date.now() + timeout
  while (!(await fn())) {
    if (Date.now() > end) throw Error(fn.toString() + ' timeout ' + requests.length + ' ' + held.size)
    await sleep(80)
  }
}
async function update(page, revision) {
  script = built.replace(/pinyin-[0-9a-f]{16}/, 'pinyin-' + revision.repeat(16))
  await page.evaluate(async () => {
    const reg = await navigator.serviceWorker.ready
    const changed = new Promise((ok) =>
      navigator.serviceWorker.addEventListener('controllerchange', () => ok(true), { once: true }),
    )
    await reg.update()
    return changed
  })
}
try {
  // 不操作页面，首次接管应只重载一次。识别文件没准备好时不应预取读音。
  const idle = await session()
  await idle.route(files['tokens.txt'].url, (r) => r.abort())
  const direct = await idle.newPage()
  await direct.addInitScript(() => {
    sessionStorage.opens = String(Number(sessionStorage.opens || 0) + 1)
    document.addEventListener('DOMContentLoaded', () => {
      window.startedAtHome = document.body.classList.contains('home')
    })
  })
  await direct.goto(url + '#/shi1/师', { waitUntil: 'domcontentloaded' })
  assert.equal(await direct.evaluate(() => window.startedAtHome), false)
  await direct.waitForFunction(
    () => crossOriginIsolated && navigator.serviceWorker.controller?.state === 'activated',
    null,
    { timeout: 5000 },
  )
  await direct.waitForSelector('#hint button')
  assert.equal(await direct.evaluate(() => sessionStorage.opens), '2')
  assert(!requests.some((p) => p.startsWith('audio/syl/')))
  await idle.close()
  requests.length = 0
  console.log('直达字页未闪首页，首次接管自动隔离一次，识别就绪前未预取读音')

  const delayed = await session()
  const waiting=await delayed.newPage()
  await waiting.addInitScript(()=>{
    window.starts=[]
    window.Worker=class extends Worker{
      constructor(...args){
        super(...args)
        this.addEventListener('message',({data})=>{if(data.failed)window.voiceFailed=true})
      }
    }
    window.syntheses=0
    const post=Worker.prototype.postMessage
    Worker.prototype.postMessage=function(data,...args){
      if(typeof data.id==='number'&&Object.keys(data).length===1)window.syntheses++
      return post.call(this,data,...args)
    }
    const start=AudioBufferSourceNode.prototype.start
    AudioBufferSourceNode.prototype.start=function(...args){
      this.addEventListener('ended',()=>this.finished=true)
      window.starts.push(this)
      return start.apply(this,args)
    }
  })
  let release
  holdVoice=new Promise(ok=>{release=ok})
  await waiting.goto(url+'#/shi1/师')
  await waiting.waitForFunction(()=>crossOriginIsolated&&!document.querySelector('#mic').disabled)
  await still(waiting)
  const exp='main .exp:not([inert])'
  await waiting.click(exp)
  await waiting.waitForSelector(exp+'[aria-busy=true]')
  await waiting.click('main .grid')
  assert.equal(await waiting.locator(exp+'[aria-busy]').count(),0)
  failVoice=true
  release()
  await waiting.waitForFunction(()=>window.voiceFailed)
  assert.equal(await waiting.evaluate(()=>starts.length),0)
  failVoice=false
  holdVoice=new Promise(ok=>{release=ok})
  await waiting.click(exp)
  await waiting.waitForSelector(exp+'[aria-busy=true]')
  await until(()=>requests.filter(x=>x==='tts/trunk.gguf').length>=2)
  release()
  await waiting.waitForSelector(exp+'.playing')
  await waiting.click('main .grid')
  await waiting.waitForFunction(()=>starts.every(s=>s.finished))
  assert.equal(await waiting.locator(exp+'.playing').count(),0)
  await waiting.click(exp)
  await waiting.waitForSelector(exp+'.playing')
  assert.equal(await waiting.evaluate(()=>window.syntheses),1)
  await delayed.close()
  await until(()=>held.size===0)
  requests.length=0
  console.log('等待、取消、下载失败重试、切换和重复点读通过')
  const ctx = await session()
  let page = await ctx.newPage()
  delay = true
  await page.goto(url, { waitUntil: 'domcontentloaded' })
  const before = await page.locator('#dock').boundingBox()
  assert.equal((await page.locator('#mic').boundingBox()).width, 64)
  assert.equal(before.x + before.width / 2, 576)
  assert(await page.isDisabled('#mic'))
  assert.equal(await page.innerText('#hint'), '点一下，读拼音')
  await page.mouse.click(5, 5)
  await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 10000 })
  assert(!(await page.evaluate(() => crossOriginIsolated)))
  await page.waitForSelector('#mic:enabled')
  assert.deepEqual(await page.locator('#dock').boundingBox(), before)
  assert.equal(await page.locator('main [data-head]:visible').count(), 24)
  assert.equal(await page.locator('main [data-final]:visible').count(), 35)
  assert.equal(await page.locator('main [data-number]:visible').count(), 4)
  for (const file of ['data/dict.json', 'data/audio.json', 'fonts/wen.woff2', 'fonts/andika.woff2'])
    assert.equal(requests.filter((p) => p === file).length, 1, file)
  await until(() => held.size === 2)
  assert.equal(
    await page.evaluate(async () => (await navigator.serviceWorker.ready).active.state),
    'activated',
  )
  console.log('字典延迟 5 秒，首屏位置稳定，四项预加载各一次；读音挂起仍已激活')
  await page.waitForFunction(async () => {
    const voice = (await (await caches.open('speech-sha256')).keys()).filter((r) => /\/tts\//.test(r.url))
    const shell = (await caches.keys()).find((n) => /^pinyin-[0-9a-f]{16}$/.test(n))
    return voice.length === 3 && !!shell && !!(await (await caches.open(shell)).match('data/speech.bin'))
  })
  delay = false
  await page.close()
  await until(() => !held.size)
  disconnected = true
  await ctx.setOffline(true)
  await ctx.unrouteAll()
  page = await ctx.newPage()
  assert((await page.goto(url)).fromServiceWorker())
  assert(await page.evaluate(() => crossOriginIsolated))
  await ctx.setOffline(true)
  await page.click('#mic')
  await page.waitForURL('**/#/shi1/*', { timeout: 9000 })
  assert.equal(await page.innerText('.grid'), '师')
  await still(page)
  await page.evaluate(()=>{
    window.seconds=0
    const start=AudioBufferSourceNode.prototype.start
    AudioBufferSourceNode.prototype.start=function(...args){
      window.seconds+=this.buffer.duration
      const meter=this.context.createAnalyser()
      this.connect(meter)
      const pcm=new Float32Array(meter.fftSize)
      function measure(){
        meter.getFloatTimeDomainData(pcm)
        if(pcm.some(v=>Math.abs(v)>.05))window.audible=true
        else requestAnimationFrame(measure)
      }
      measure()
      return start.apply(this,args)
    }
  })
  await page.click(exp)
  await page.waitForFunction(()=>window.audible&&window.seconds>3)
  assert(await page.evaluate(()=>window.seconds<18))
  console.log('断网重开能读解释，捕获到真实非静音信号')
  console.log('新页面断网打开，已隔离并识别 shī')
  await page.click('#home')
  await page.click('#write')
  await still(page)
  await draw(page, ten)
  await first(page, '十')
  assert(await page.evaluate(async () => !!(await caches.match(new URL('data/strokes.bin', location.href)))))
  console.log('新页面断网打开，已隔离并识别 shī、手写十')
  await page.close()
  await ctx.setOffline(false)
  disconnected = false
  await until(() => !held.size)
  requests.length = 0
  limit = 40
  fail = 'audio/syl/a1.mp3'
  page = await ctx.newPage()
  assert((await page.goto(url)).fromServiceWorker())
  await until(async () => held.size === 2 && (await media(page)).length >= 40)
  // 两个后台请求均挂起时，当前点读仍能立即取回完整音频并存好。
  limit = 1
  const urgent = 'audio/syl/shi1.mp3'
  await page.evaluate(async (path) => {
    const response = await fetch(path, { signal: AbortSignal.timeout(3000) })
    if (!response.ok) throw Error(path)
    await response.arrayBuffer()
  }, urgent)
  const partial = await media(page)
  assert(partial.includes(urgent))
  assert(!partial.includes(fail))
  assert(max <= 3)
  // 尚未补齐时切换版本，确保旧任务结束后新任务仍只取缺项。
  await page.mouse.click(5, 5)
  await page.evaluate(() => navigator.serviceWorker.controller.postMessage('pause'))
  await until(() => held.size === 0)
  requests.length = 0
  const word='audio/word/老师-lǎo-shī.mp3'
  await page.evaluate(async path=>{
    await (await fetch(path)).arrayBuffer()
    await (await caches.open('pinyin-media')).put('audio/exp/old.mp3',new Response('old'))
    const voiceCache=await caches.open('speech-sha256')
    await voiceCache.put(new URL('tts/trunk.gguf?sha256=old',location.href).href,new Response('old'))
    await voiceCache.put(new URL('data/speech.bin?sha256=old',location.href).href,new Response('old'))
  },word)
  requests.length=0
  await update(page, 'd')
  await page.waitForFunction(()=>navigator.serviceWorker.controller.state==='activated')
  await until(() => held.size === 2)
  assert(!requests.some((p) => partial.includes(p)))
  assert.deepEqual(await media(page), partial)
  assert.deepEqual(await page.evaluate(async path=>{
    const cache=await caches.open('pinyin-media')
    return [!!await cache.match(path),!!await cache.match('audio/exp/old.mp3')]
  },word),[true,false])
  assert(!requests.some(x=>x===word||x.startsWith('tts/')||x==='data/speech.bin'))
  await page.close()
  await until(() => held.size === 0)
  // 更新后立刻断网重开：壳缓存自带 speech.bin，点词语在播词录音前同步唤醒 AudioContext 并连播解释，同时清理旧哈希缓存。
  disconnected = true
  await ctx.setOffline(true)
  page = await ctx.newPage()
  await page.addInitScript(() => {
    window.events = []
    const OrigCtx = window.AudioContext
    window.AudioContext = class extends OrigCtx {
      constructor(...args) {
        super(...args)
        window.events.push('ctx')
      }
    }
    const origPlay = HTMLMediaElement.prototype.play
    HTMLMediaElement.prototype.play = function (...args) {
      window.events.push('audio')
      return origPlay.apply(this, args)
    }
    const start = AudioBufferSourceNode.prototype.start
    AudioBufferSourceNode.prototype.start = function (...args) {
      window.events.push('tts')
      const meter = this.context.createAnalyser()
      this.connect(meter)
      const pcm = new Float32Array(meter.fftSize)
      function measure() {
        meter.getFloatTimeDomainData(pcm)
        if (pcm.some((v) => Math.abs(v) > 0.05)) window.audible = true
        else requestAnimationFrame(measure)
      }
      measure()
      return start.apply(this, args)
    }
  })
  assert((await page.goto(url + '#/shi1/师')).fromServiceWorker())
  await page.waitForSelector('.word[data-audio*="tts:"]')
  await still(page)
  await page.click('.word[data-audio*="tts:"]')
  await page.waitForFunction(() => window.audible && window.events.includes('tts'))
  const events = await page.evaluate(() => window.events)
  assert(events.indexOf('ctx') >= 0 && events.indexOf('ctx') < events.indexOf('audio'), String(events))
  assert(events.indexOf('audio') < events.indexOf('tts'), String(events))
  const stale = await page.evaluate(async () =>
    (await (await caches.open('speech-sha256')).keys())
      .map((r) => r.url)
      .filter((u) => u.includes('sha256=old')),
  )
  assert.deepEqual(stale, [])
  console.log('更新后断网点词语同步唤醒并连播解释，旧哈希已清理')
  await page.close()
  await ctx.setOffline(false)
  disconnected = false
  await until(() => held.size === 0)
  requests.length = 0
  limit = Infinity
  page = await ctx.newPage()
  await page.goto(url)
  await until(async () => (await media(page)).length === total - 1, 90000)
  assert(!requests.some((p) => partial.includes(p)))
  assert.equal(requests.filter((p) => p === fail).length, 1)
  const missing = fail
  fail = ''
  requests.length = 0
  await ctx.setOffline(true)
  await page.waitForFunction(() => !navigator.onLine)
  await ctx.setOffline(false)
  await until(async () => (await media(page)).length === total)
  assert.deepEqual(requests.filter(optional), [missing])
  console.log('中断续存、500 隔离、联网补缺通过，后台最大并发', max)
  await page.goto(url + '#/shi1')
  await page.evaluate(() => {
    const orig = HTMLMediaElement.prototype.play
    HTMLMediaElement.prototype.play = function () {
      this.loop = true
      return orig.call(this)
    }
  })
  await page.click('.grid')
  await page.waitForSelector('.playing')
  await update(page, 'a')
  await page.waitForTimeout(200)
  assert(await page.locator('.playing').count())
  await page.click('#mic')
  await page.waitForSelector('.listening')
  await update(page, 'b')
  assert(await page.locator('.listening').count())
  assert.deepEqual(requests.filter(optional), [missing])
  await ctx.close()
  console.log('播放、录音中更新未重载')
  const legacy = await session()
  page = await legacy.newPage()
  script = old.replace(/pinyin-[0-9a-f]{16}/, 'pinyin-1111111111111111')
  await page.goto(url + 'probe')
  await page.evaluate(async () => {
    await navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' })
    await navigator.serviceWorker.ready
  })
  await page.waitForFunction(() => !!navigator.serviceWorker.controller)
  requests.length = 0
  await update(page, 'c')
  await page.waitForFunction(() => navigator.serviceWorker.controller?.state === 'activated', null, {
    timeout: 60000,
  })
  assert.equal((await media(page)).length, total)
  assert.equal(requests.filter(optional).length, 0)
  await legacy.close()
  console.log('旧版升级复用全部媒体，零读音和图片请求')
} finally {
  await browser.close()
  server.closeAllConnections()
  server.close()
}
