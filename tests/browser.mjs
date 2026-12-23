import { chromium } from 'playwright'
import { resolve } from 'node:path'
import { mkdir } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { preview } from 'vite'
import { readFileSync } from 'node:fs'
import { files } from './model-cache.mjs'
import { voice } from './voice.mjs'
const dict = JSON.parse(readFileSync('dist/data/dict.json'))
const most = Object.keys(dict.syllables).sort(
  (a, b) => dict.syllables[b].c.length - dict.syllables[a].c.length,
)[0]
const server = await preview({ preview: { host: '127.0.0.1', port: 0 } })
const url = server.resolvedUrls.local[0]
const dir = process.argv[2]
if (dir) await mkdir(dir, { recursive: true })
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM,
  args: [
    '--use-fake-device-for-media-stream',
    '--use-fake-ui-for-media-stream',
    '--use-file-for-fake-audio-capture=' + voice,
  ],
})
try {
  const context = await browser.newContext({ viewport: { width: 1152, height: 720 } })
  let page = await context.newPage()
  for (const [name, asset] of Object.entries(files)) {
    await context.route(asset.url, (route) =>
      route.fulfill({
        path: 'node_modules/.cache/model/' + name,
        headers: { 'Access-Control-Allow-Origin': '*' },
      }),
    )
  }
  const media = JSON.parse(readFileSync('dist/data/audio.json'))
  for (const file of ['老师-lǎo-shī.mp3', '狮子-shī-zi.mp3']) {
    const path = 'audio/word/' + file
    if (!media.includes(path)) {
      media.push(path)
      await context.route(new URL(path, url).href, (r) => r.fulfill({ path: 'tests/fixtures/' + path }))
    }
  }
  await context.route(url + 'data/audio.json', (r) => r.fulfill({ json: media }))
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const shot = (name) => capture(page, name)
  const capture = async (page, name) => {
    if (!dir) return
    await page.evaluate(() => document.fonts.ready)
    await page.screenshot({ path: resolve(dir, name + '.png') })
  }
  await context.addInitScript(() => {
    window.hints = []
    window.startTime = performance.now()
    new MutationObserver(() => {
      const hint = document.querySelector('#hint')
      if (hint?.textContent) window.hints.push([performance.now() - window.startTime, hint.textContent])
    }).observe(document, { childList: true, subtree: true })
    // 真实识别照常运行，只在指定用例中替换声学模型的候选概率。
    window.Worker = class extends Worker {
      constructor(...args) {
        super(...args)
        if (!navigator.onLine) {
          const post = this.postMessage.bind(this)
          this.postMessage = (msg, ...args) =>
            msg.url ? setTimeout(() => post(msg, ...args), 350) : post(msg, ...args)
        }
        this.addEventListener('message', ({ data }) => {
          if (window.scores && data.result)
            data.result = {
              syllables: ['shi1'],
              words: [],
              candidates: window.scores.map((p, i) => ({ key: ['shi1', 'si1', 'shi2', 'si4'][i], p })),
            }
        })
      }
    }
    window.played = []
    window.overlaps = []
    const original = HTMLMediaElement.prototype.play
    HTMLMediaElement.prototype.play = function () {
      this.addEventListener(
        'playing',
        () => {
          window.played.push(decodeURI(this.src).split('/audio/')[1])
          if (document.body.classList.contains('listening')) window.overlaps.push(this.src)
        },
        { once: true },
      )
      return original.call(this)
    }
  })
  const recorded = () => page.evaluate(() => window.played)
  const cached = () =>
    page.evaluate(async () => {
      const names = (await caches.keys()).filter((n) => n.startsWith('pinyin-'))
      const keys = await Promise.all(names.map(async (n) => (await caches.open(n)).keys()))
      return keys.flat().map((r) => decodeURI(r.url).split('/pinyin-dict/')[1])
    })
  let corrupt = true
  let release
  const hold = new Promise((resolve) => {
    release = resolve
  })
  await context.route(files['tokens.txt'].url, async (r) => {
    if (!corrupt) return r.fallback()
    await hold
    await r.fulfill({ body: 'bad', headers: { 'Access-Control-Allow-Origin': '*' } })
  })
  await page.goto(url)
  await page.waitForFunction(() => !!navigator.serviceWorker.controller && crossOriginIsolated)
  await page.waitForFunction(
    () =>
      document.querySelector('#hint').textContent.includes('正在下载') &&
      parseInt(document.querySelector('#mic').style.getPropertyValue('--progress')) > 0,
  )
  await shot('downloading')
  release()
  await page.waitForSelector('#hint button')
  assert(await page.isDisabled('#mic'))
  assert.match(await page.innerText('#hint'), /下载没完成/)
  assert(await page.evaluate(() => window.hints.some(([, t]) => t.includes('正在下载'))))
  assert(
    await page.evaluate(() =>
      getComputedStyle(document.querySelector('#mic'), '::before').backgroundImage.includes(
        'conic-gradient',
      ),
    ),
  )
  await shot('failed')
  corrupt = false
  await page.click('#hint button')
  await page.waitForFunction(
    () =>
      document.querySelector('#status').textContent === '' && !document.querySelector('#mic').disabled,
  )
  await page.waitForSelector('#mic:enabled')
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true))
  const continuity = await page.evaluate(async () => {
    const mic = document.querySelector('#mic')
    const home = mic.getBoundingClientRect()
    document.querySelector('#spell').click()
    const anim = mic
      .getAnimations()
      .find((a) => a instanceof Animation && a.effect.getKeyframes().some((f) => f.transform))
    anim.pause()
    anim.currentTime = 120
    const mid = mic.getBoundingClientRect()
    document.querySelector('#home').click()
    const reversed = mic.getBoundingClientRect()
    return (
      home.width === 220 &&
      mid.width < 220 &&
      mid.width > 88 &&
      Math.abs(reversed.top - mid.top) < 1 &&
      Math.abs(reversed.width - mid.width) < 1 &&
      document.querySelector('#mic') === mic
    )
  })
  assert(continuity)
  const first = await cached()
  for (const path of ['index.html', 'data/dict.json', 'data/audio.json', 'data/words.json'])
    assert(first.includes(path), path)
  assert(!first.some((x) => /^audio\/(word|exp)\//.test(x)))
  await page.click('#mic')
  await page.waitForSelector('.listening')
  assert.equal(await page.innerText('#hint'), '我在听')
  await shot('listening')
  await page.waitForURL('**/#/shi1/*', { timeout: 9000 })
  await page.waitForSelector('.chosen[data-key="shi1"]')
  await page.waitForTimeout(750)
  await shot('mic-shi1')
  await page.waitForFunction(() => window.played.length >= 2, null, { timeout: 5000 })
  assert.deepEqual((await recorded()).slice(0, 2), ['syl/shi1.mp3', 'word/老师-lǎo-shī.mp3'])
  await page.waitForFunction(
    async () => !!(await caches.match(new URL('audio/word/老师-lǎo-shī.mp3', location.href))),
  )
  assert(!(await cached()).includes('audio/word/狮子-shī-zi.mp3'))
  await page.click('#compare')
  await page.waitForSelector('.cell.playing[data-key="shi1"]')
  await page.waitForFunction(
    () => {
      const el = document.querySelector('.cell.playing[data-key="shi1"]')
      return (
        el && getComputedStyle(el).backgroundColor === getComputedStyle(document.documentElement).color
      )
    },
    null,
    { timeout: 1400 },
  )
  await page.waitForSelector('.cell.playing[data-key="si1"]')
  await shot('compare')
  assert.deepEqual((await recorded()).slice(-2), ['syl/shi1.mp3', 'syl/si1.mp3'])
  await page.click('header', { position: { x: 400, y: 30 } })
  assert.equal(await page.locator('.cell.playing').count(), 0)
  assert.deepEqual(await page.evaluate(() => window.overlaps), [])
  console.log('麦克风', decodeURI(page.url()))
  const syllables = media.filter((p) => p.startsWith('audio/syl/'))
  await page.waitForFunction(
    async (paths) => {
      const stored = new Set(
        (await (await caches.open('pinyin-media')).keys()).map((r) => decodeURI(r.url)),
      )
      return paths.every((p) => stored.has(new URL(p, location.href).href))
    },
    syllables,
    { timeout: 90000, polling: 300 },
  )
  const offlineUrl = page.url()
  await page.close()
  page = await context.newPage()
  await context.setOffline(true)
  page.on('pageerror', (e) => errors.push(e.message))
  assert((await page.goto(offlineUrl)).fromServiceWorker())
  await page.waitForSelector('#mic:enabled')
  // Chromium 隔离导航会切换进程，单独验证新窗口收到断网事件时的提示。
  await context.setOffline(false)
  await context.setOffline(true)
  await page.waitForSelector('#status.on', { state: 'visible' })
  await page.waitForFunction(() => document.querySelector('#status').innerText)
  assert.equal(await page.innerText('#status'), '离线可用')
  assert(await page.evaluate(() => window.hints.some(([, t]) => t.includes('正在准备'))))
  assert(await page.evaluate(() => crossOriginIsolated))
  assert(
    await page.evaluate(() =>
      window.hints.every(([ms, t]) => !t.includes('下载') && (!t.includes('正在准备') || ms >= 300)),
    ),
  )
  await page.click('.word[data-audio]')
  await page.waitForFunction(() => window.played.length > 0, null, { timeout: 3000 })
  assert.equal((await recorded())[0], 'word/老师-lǎo-shī.mp3')
  await page.click('.cell[data-key="shi1"]')
  await page.waitForSelector('.tone .playing', { state: 'attached', timeout: 3000 })
  await page.click('[data-char="狮"]')
  await page.goBack()
  await page.waitForSelector('.grid')
  await page.waitForTimeout(220)
  await shot('offline')
  async function hear(selector, ...expected) {
    await page.evaluate(() => {
      window.played = []
    })
    await page.click(selector)
    await page.waitForFunction((n) => window.played.length >= n, expected.length, { timeout: 4000 })
    assert.deepEqual(await recorded(), expected)
  }
  for (const target of ['.grid', '.picture [data-read]'])
    await hear(target, 'syl/shi1.mp3', 'word/老师-lǎo-shī.mp3')
  await page.goto(url + '#/shen1')
  await hear('[data-row="shen"] [data-guide="sh"]', 'syl/shen1.mp3')
  assert.deepEqual(
    await page.locator('[data-kind]').evaluateAll((bs) => bs.map((b) => b.dataset.kind)),
    ['sh', 's', '-n', 'ng'],
  )
  await shot('mouth-pairs')
  await hear('[data-kind="s"]', 'syl/sen1.mp3')
  await hear('[data-kind="ng"]', 'syl/seng1.mp3')
  await hear('.diagram', 'syl/seng1.mp3')
  await page.mouse.click(8, 8)
  assert.equal(await page.locator('dialog[open]').count(), 0)
  await page.click('#spell')
  await page.click('[data-final="er"]')
  await page.click('[data-number="2"]')
  await page.waitForSelector('.chosen[data-key="er2"]')
  await page.click('#spell')
  await page.click('[data-final="ang"]')
  await page.click('[data-number="3"]')
  await page.waitForSelector('.needed [data-head="zh"]:enabled')
  await shot('spell-reminder')
  await page.click('[data-number="3"]')
  assert.equal(await page.locator('.needed').count(), 0)
  await page.click('#home')
  await page.click('#spell')
  await page.click('[data-head="zh"]')
  assert(await page.isDisabled('[data-final="in"]'))
  await page.click('[data-head="zh"]')
  assert(await page.isEnabled('[data-final="in"]'))
  for (const s of ['[data-head="zh"]', '[data-final="ang"]', '[data-number="3"]']) await page.click(s)
  assert.equal(await page.innerText('.grid'), dict.syllables.zhang3.c[0])
  await page.goto(url + '#/chang2/长')
  await page.waitForSelector('.chosen[data-key="chang2"]')
  assert.equal(await page.innerText('.grid'), '长')
  await page.context().setOffline(false)
  await page.goto(url + '#/word/shi1-zi5')
  await page.waitForFunction(() => window.played.includes('word/狮子-shī-zi.mp3'))
  await page.click('.wordpage [data-letter="子"]')
  assert.equal(await page.innerText('.grid'), '子')
  assert.equal(await page.innerText('#back'), '狮子')
  await page.waitForTimeout(700)
  await shot('word-return')
  await page.click('#back')
  await page.waitForSelector('.wordpage')
  await page.close()
  page = await context.newPage()
  await context.setOffline(true)
  page.on('pageerror', (e) => errors.push(e.message))
  assert((await page.goto(url)).fromServiceWorker())
  await page.waitForSelector('#mic:enabled')
  await page.click('#home')
  await page.click('#examples [data-letter="蓝"]')
  assert.equal(await page.innerText('.grid'), '蓝')
  await page.click('#home')
  await page.click('#mic')
  await page.waitForURL('**/#/shi1/*', { timeout: 9000 })
  console.log('断网重开、播放、自己拼、多音字、词语、离线识别通过')
  await page.context().setOffline(false)
  await page.waitForTimeout(750)
  await page.click('#mic')
  await page.click('#mic')
  await page.waitForFunction(() => document.querySelector('#hint').textContent === '再读一次')
  assert.equal(await page.innerText('.grid'), '师')
  await shot('silent')
  await page.evaluate(() => {
    window.scores = [0.38, 0.32, 0.2, 0.1]
  })
  await page.click('#mic')
  await page.waitForSelector('#others [aria-pressed=true]')
  for (const k of ['si1', 'shi1']) {
    await page.click('#others [data-open="' + k + '"]')
    assert.equal(await page.locator('#others button').count(), 4)
    assert.equal(await page.getAttribute('#others [aria-pressed=true]', 'data-open'), k)
  }
  await shot('candidates')
  await page.evaluate(() => {
    window.scores = [0.15, 0.14, 0.13, 0.12]
  })
  await page.click('#mic')
  assert.equal(await page.locator('#others button').count(), 0)
  await page.waitForFunction(() => document.querySelector('#hint').textContent === '没听清，再读一次')
  await shot('unclear')
  await page.evaluate(() => {
    window.scores = [0.38, 0.32, 0.2, 0.1]
  })
  await page.click('#mic')
  await page.waitForSelector('#others button')
  await page.click('#home')
  assert.equal(await page.locator('#others button').count(), 0)
  await page.goto(url + '#/shi1')
  await page.evaluate(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      throw new DOMException('test', 'NotFoundError')
    }
  })
  await page.click('#mic')
  assert.equal(await page.innerText('dialog[open] h2'), '麦克风暂时用不了')
  await page.mouse.click(5, 5)
  await page.evaluate(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      throw new DOMException('test', 'NotAllowedError')
    }
  })
  await page.click('#mic')
  await page.waitForSelector('dialog[open]')
  assert.equal(await page.innerText('dialog h2'), '还没允许用麦克风，请大人在浏览器设置里打开')
  await shot('denied')
  await page.keyboard.press('Escape')
  const failures = []
  const sizes = [
    [1152, 720],
    [720, 1152],
    [390, 844],
    [1152, 620],
    [800, 1180],
    [390, 780],
  ]
  const look = async ([width, height]) => {
    const page = await context.newPage()
    page.on('pageerror', (e) => errors.push(e.message))
    const shot = (name) => capture(page, name)
    await page.goto(url)
    for (const colorScheme of ['light', 'dark']) {
      await page.setViewportSize({ width, height })
      await page.emulateMedia({ colorScheme })
      const suffix = '-' + width + 'x' + height + '-' + colorScheme
      for (const [name, path] of [
        ['home', ''],
        ['shi', 'shi1'],
        ['yi', 'yi1'],
        ['yi4', 'yi4'],
        ['long', 'jing1/睛'],
        ['er', 'er2'],
        ['hong', 'hong2'],
        ['most', most],
        ['shen', 'shen1/身'],
        ['xing', 'xing1/星'],
        ['lao', 'lao3/老'],
        ['word', 'word/shi1-zi5'],
        ['more', 'more/shi4/' + dict.syllables.shi4.c.at(-1)],
        ['spell', 'spell'],
      ]) {
        await page.goto(url + '#/' + path)
        await page.waitForFunction((path) => decodeURI(location.hash) === '#/' + path, path)
        await page.waitForFunction((home) => {
          const mic = document.querySelector('#mic')
          return (
            document.body.classList.contains('home') === home &&
            mic.getAnimations().every((a) => a.playState === 'finished') &&
            Math.abs(mic.getBoundingClientRect().width - (home ? 220 : innerWidth <= 600 ? 76 : 88)) <
              0.1
          )
        }, name === 'home')
        await page.evaluate(async () => {
          await document.fonts.ready
          await Promise.all(
            document
              .getAnimations()
              .filter((a) => a.effect.getComputedTiming().iterations !== Infinity)
              .map((a) => a.finished.catch(() => {})),
          )
        })
        if (dict.syllables[path]?.c.length)
          assert.equal(await page.innerText('.grid'), dict.syllables[path].c[0])
        if (name === 'word') {
          await page.waitForFunction(() => document.querySelector('.wordpage img')?.naturalWidth)
          assert((await page.locator('.wordpage img').boundingBox()).width >= 100)
        }
        if (name === 'spell') assert.equal(await page.innerText('[data-head=""]'), '无声母')
        if (name === 'home') assert((await page.locator('#spell').boundingBox()).y >= 8)
        await shot(name + suffix)
        const box = await page.locator('#mic').boundingBox()
        assert(Math.abs(box.x + box.width / 2 - width / 2) < 1)
        if (width === 1152 && ['shi', 'shen', 'lao', 'xing'].includes(name)) {
          const left = await page.locator('.board').boundingBox(),
            right = await page.locator('.detail').boundingBox()
          assert.equal(left.height, right.height)
          const end = await page.locator('.exp:not([inert])').boundingBox()
          assert(end.y + end.height < right.y + right.height, name + ' explanation overflow')
          const terms = await page.locator('.words').boundingBox(),
            start = await page.locator('.exp rt').first().boundingBox()
          assert(start.y >= terms.y + terms.height, name + ' ruby overlap')
        }
        if (name === 'shi' || name === 'xing') {
          const gaps = await page.locator('.word').evaluateAll((words) =>
            words.map((w) => {
              const outer = w.getBoundingClientRect(),
                inner = w.querySelector('span').getBoundingClientRect()
              return [inner.top - outer.top, outer.bottom - inner.bottom]
            }),
          )
          for (const [top, bottom] of gaps) assert(top >= 5 && Math.abs(top - bottom) < 2)
        }
        const issues = await page.evaluate(checkLayout)
        if (issues.length) failures.push([name + suffix, issues])
        if (name === 'shi') {
          await page.locator('.guide').first().click()
          await shot('mouth' + suffix)
          await page.click('[data-kind="s"]')
          await page.keyboard.press('Escape')
        }
      }
    }
    await page.close()
  }
  // 每次三个窗口，再多会抢内存。
  for (const group of [sizes.slice(0, 3), sizes.slice(3)]) await Promise.all(group.map(look))
  await context.setOffline(false)
  const sample = await browser.newPage({
    serviceWorkers: 'block',
    viewport: { width: 390, height: 780 },
    reducedMotion: 'reduce',
  })
  const chars = [...'是事试市室视式世似适示饰士释势誓柿侍氏仕']
  assert.equal(chars.length, 20)
  dict.syllables.shi4.c = chars
  Object.assign(dict.entries, {
    '侍|shi4': {
      w: [['侍候', 'shì hou']],
      e: '在身边照顾别人。',
      ep: 'zài shēn biān zhào gù bié rén 。',
    },
    '氏|shi4': {
      w: [['姓氏', 'xìng shì']],
      e: '姓氏是名字前面的姓。',
      ep: 'xìng shì shì míng zi qián miàn de xìng 。',
    },
    '仕|shi4': {
      w: [['出仕', 'chū shì']],
      e: '古时候，人们把出去做官叫出仕。',
      ep: 'gǔ shí hou ， rén men bǎ chū qù zuò guān jiào chū shì 。',
    },
  })
  await sample.route('**/data/dict.json', (r) => r.fulfill({ json: dict }))
  for (const [name, asset] of Object.entries(files))
    await sample.route(asset.url, (r) =>
      r.fulfill({
        path: 'node_modules/.cache/model/' + name,
        headers: { 'Access-Control-Allow-Origin': '*' },
      }),
    )
  await sample.goto(url + '#/shi4')
  await sample.waitForSelector('.letters')
  await sample.click('#home')
  assert.equal(await sample.locator('#mic').evaluate((b) => b.getAnimations().length), 0)
  await sample.goto(url + '#/shi4')
  await sample.waitForSelector('.letters')
  const portion = () =>
    sample.locator('.letters').evaluate((rail) => {
      const r = rail.getBoundingClientRect()
      return [...rail.children].map((b) => {
        const t = b.getBoundingClientRect()
        return Math.max(0, Math.min(r.right, t.right) - Math.max(r.left, t.left)) / t.width
      })
    })
  assert((await portion()).some((v) => v > 0.45 && v < 0.55))
  await sample.goto(url + '#/shi4/仕')
  await sample.waitForSelector('[data-char="仕"][aria-pressed=true]')
  assert((await portion()).at(-1) > 0.99)
  await sample.waitForSelector('#mic:enabled')
  if (dir) await sample.screenshot({ path: resolve(dir, 'twenty.png') })
  assert.deepEqual(errors, [])

  assert.deepEqual(failures, [])
  console.log('六种尺寸、深浅色和 20 字横滑通过')
} finally {
  await browser.close()
  await server.close()
}

function checkLayout() {
  const problems = []
  if (document.documentElement.scrollWidth > innerWidth) problems.push('page width')
  if (innerWidth === 1152 && document.documentElement.scrollHeight > innerHeight)
    problems.push('page height ' + document.documentElement.scrollHeight)
  function clipped(button) {
    const r = button.getBoundingClientRect()
    const scroll = button.closest('.letters, .chars, .story, .options>div,#others')
    if (!scroll) return r
    const b = scroll.getBoundingClientRect()
    return {
      left: Math.max(r.left, b.left),
      right: Math.min(r.right, b.right),
      top: Math.max(r.top, b.top),
      bottom: Math.min(r.bottom, b.bottom),
    }
  }
  const buttons = [...document.querySelectorAll('button:enabled')].filter((b) => b.offsetWidth && !b.inert)
  for (const [i, b] of buttons.entries()) {
    const box = b.getBoundingClientRect(),
      name = b.id || b.innerText
    if (box.width < 56 || box.height < 56) problems.push([name, box.width, box.height])
    const tree = document.createTreeWalker(b, NodeFilter.SHOW_TEXT)
    while (tree.nextNode()) {
      const range = new Range()
      range.selectNodeContents(tree.currentNode)
      // 拼音字体上下自带空白，只量字本身的高度。
      const size = parseFloat(getComputedStyle(tree.currentNode.parentElement).fontSize)
      for (const r of range.getClientRects()) {
        const blank = Math.max(0, (r.height - size) / 2)
        if (
          r.width &&
          (r.left < box.left - 1 ||
            r.right > box.right + 1 ||
            r.top + blank < box.top - 1 ||
            r.bottom - blank > box.bottom + 1)
        )
          problems.push([
            name,
            'overflow',
            tree.currentNode.textContent,
            r.top - box.top,
            box.bottom - r.bottom,
          ])
      }
    }
    for (const other of buttons.slice(0, i)) {
      const r = clipped(other),
        a = clipped(b)
      if (
        Math.min(a.right, r.right) > Math.max(a.left, r.left) &&
        Math.min(a.bottom, r.bottom) > Math.max(a.top, r.top)
      )
        problems.push([name, 'overlap', other.innerText])
    }
  }
  return problems
}
