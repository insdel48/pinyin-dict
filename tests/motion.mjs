// 动效的规矩：能打断、不残留、不移动版面、正在读的看得见、减少动态效果时不移动。
import { chromium } from 'playwright'
import { resolve } from 'node:path'
import assert from 'node:assert/strict'
import { preview } from 'vite'
import { files } from './model-cache.mjs'
const server = await preview({ preview: { host: '127.0.0.1', port: 0 } })
const url = server.resolvedUrls.local[0]
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM,
  args: [
    '--use-fake-device-for-media-stream',
    '--use-fake-ui-for-media-stream',
    '--use-file-for-fake-audio-capture=' + resolve('tests/fixtures/shi1.wav'),
    '--autoplay-policy=no-user-gesture-required',
  ],
})
const errors = []
async function open(options = {}, hash = '') {
  const page = await browser.newPage({
    viewport: { width: 1152, height: 620 },
    serviceWorkers: 'block',
    hasTouch: true,
    ...options,
  })
  page.on('pageerror', (e) => errors.push(e.message))
  for (const [name, asset] of Object.entries(files))
    await page.route(asset.url, (r) =>
      r.fulfill({
        path: 'node_modules/.cache/model/' + name,
        headers: { 'Access-Control-Allow-Origin': '*' },
      }),
    )
  await page.goto(url + hash)
  await page.waitForSelector('#mic:enabled')
  return page
}
// 用真实的触摸坐标连点，同时看每一帧：页面不许出现滚动条，旧画面不许点得到、不许堆积。
async function rush(page, taps) {
  await page.evaluate(() => {
    const bad = (window.bad = new Set())
    window.watching = true
    const frame = () => {
      if (document.documentElement.scrollWidth > innerWidth) bad.add('横向溢出')
      const old = document.querySelectorAll('.ghost:not(.flyer)')
      if (old.length > 4) bad.add('旧画面堆积')
      for (const g of old) if (!g.inert) bad.add('旧画面能点')
      if (window.watching) requestAnimationFrame(frame)
    }
    requestAnimationFrame(frame)
  })
  for (const [selector, ms] of taps) {
    const at = await page.evaluate((s) => {
      const r = document.querySelector(s).getBoundingClientRect()
      return [r.x + r.width / 2, r.y + r.height / 2]
    }, selector)
    await page.touchscreen.tap(...at)
    await page.waitForTimeout(ms)
  }
  await page.waitForFunction(() => !document.querySelector('.ghost'))
  return page.evaluate(() => {
    window.watching = false
    return [...window.bad]
  })
}
const listenToPlays = (page) =>
  page.evaluate(() => {
    window.played = []
    const play = HTMLMediaElement.prototype.play
    HTMLMediaElement.prototype.play = function () {
      window.played.push(decodeURI(this.src).split('/audio/')[1])
      return play.call(this)
    }
  })
try {
  const page = await open()
  // 孩子会连点。
  assert.deepEqual(
    await rush(page, [
      ['#examples [data-letter="十"]', 60],
      ['.cell[data-key="shi1"]', 50],
      ['.cell[data-key="shi4"]', 70],
      ['[data-char="市"]', 40],
      ['[data-char="事"]', 30],
      ['.cell[data-key="si4"]', 60],
      ['#home', 80],
      ['#spell', 50],
      ['[data-head="sh"]', 30],
      ['[data-final="i"]', 30],
      ['[data-number="4"]', 40],
      ['#home', 60],
      ['#examples [data-letter="星"]', 0],
    ]),
    [],
  )
  assert.equal(await page.innerText('main .grid'), '星')

  // 选中框滑到一半再点别处，从看得见的位置接着走。
  const jump = await page.evaluate(async () => {
    const frameOf = (el) => {
      const r = el.getBoundingClientRect(),
        t = new DOMMatrix(getComputedStyle(el, '::before').transform)
      return r.x + r.width / 2 + t.e
    }
    const cell = (n) => document.querySelector(`.cell[data-key="xing${n}"]`)
    cell(4).click()
    const a = cell(4)
      .getAnimations({ subtree: true })
      .find((a) => a.id === 'glide')
    a.pause()
    a.currentTime = 70
    const mid = frameOf(cell(4))
    cell(2).click()
    return { mid, next: frameOf(cell(2)) }
  })
  assert(Math.abs(jump.mid - jump.next) < 2, JSON.stringify(jump))

  // 读到哪一条，哪一条就亮着。
  await page.goto(url + '#/shi1/师')
  await page.waitForFunction(() => document.querySelector('main .grid')?.innerText === '师')
  for (const s of ['.word[data-audio]', '.exp[data-audio]']) {
    await page.tap(s)
    await page.waitForSelector(s + '.playing')
  }
  await page.tap('.grid')
  await page.waitForSelector('.cell.playing[data-key="shi1"]')
  await page.waitForSelector('.word.playing')
  assert.equal(await page.locator('.cell.playing').count(), 0)

  // 比一比：触摸和键盘都能再点一次就停；停下马上重来，旧的一轮不影响新的。
  await page.goto(url + '#/shi1/师')
  await listenToPlays(page)
  const on = '#compare[aria-pressed=true]'
  for (const press of [() => page.tap('#compare'), () => page.press('#compare', 'Enter')]) {
    await press()
    await page.waitForSelector('.cell.playing')
    await press()
    assert.equal(await page.locator('.playing,' + on).count(), 0)
  }
  await page.evaluate(() => (window.played = []))
  await page.tap('#compare')
  await page.waitForSelector('.cell.playing')
  // 正好停在两个音之间。
  await page.waitForFunction(() => !document.querySelector('.cell.playing'), null, { polling: 5 })
  await page.evaluate(() => {
    document.querySelector('#compare').click()
    document.querySelector('#compare').click()
  })
  await page.waitForTimeout(220)
  assert.equal(await page.locator(on).count(), 1)
  await page.waitForFunction(() => !document.querySelector('#compare[aria-pressed=true]'))
  assert.deepEqual(await page.evaluate(() => window.played), ['syl/shi1.mp3', 'syl/shi1.mp3', 'syl/si1.mp3'])

  // 离场的旧画面和原来的位置分毫不差，宽屏、竖屏、手机都一样。
  for (const [width, height] of [[1152, 620], [800, 1180], [390, 780]]) {
    await page.setViewportSize({ width, height })
    for (const [hash, go] of [
      ['#/word/shi1-zi5', '.wordpage [data-letter="子"]'],
      ['#/word/shi1-zi5', '#spell'],
      ['#/shi1/师', '#spell'],
      ['#/shi1/师', '#home'],
      ['#/spell', '#home'],
    ]) {
      await page.goto('about:blank')
      await page.goto(url + hash)
      await page.waitForSelector('#mic:enabled')
      await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.effect.getComputedTiming().endTime === Infinity || a.finished)))
      const [before, after] = await page.evaluate((go) => {
        const boxes = (root) =>
          [...root.querySelectorAll('.card,.cell,.grid,.word,.exp,[data-open],[data-head],[data-final]')].map((e) => {
            const r = e.getBoundingClientRect()
            return [r.x, r.y, r.width, r.height].map(Math.round).join()
          })
        const old = boxes(document.querySelector('body > main'))
        document.querySelector(go).click()
        return [old, boxes(document.querySelector('body > .ghost'))]
      }, go)
      assert(before.length)
      assert.deepEqual(after, before, width + ' ' + hash)
    }
  }
  await page.setViewportSize({ width: 1152, height: 620 })
  await page.goto(url + '#/shi1/师')
  await listenToPlays(page)

  // 字飞到一半改窗口大小，落点那个字要露出来。
  await page.tap('#home')
  await page.waitForFunction(() => !document.querySelector('.ghost'))
  const landed = await page.evaluate(async () => {
    document.querySelector('#examples [data-letter="十"]').click()
    window.dispatchEvent(new Event('resize'))
    await new Promise(requestAnimationFrame)
    document.querySelector('main .detail').getAnimations().forEach((a) => a.finish())
    return getComputedStyle(document.querySelector('main .grid span')).opacity
  })
  assert.equal(landed, '1')

  // 同一个音换字，配图取不到时不留破图和空按钮。
  await page.route('**/pics/**', (r) => r.abort())
  await page.goto(url + '#/shi2/十')
  await page.waitForSelector('[data-char="石"]')
  await page.evaluate(() => document.querySelector('[data-char="石"]').click())
  await page.waitForFunction(() => document.querySelector('main .picture [data-read]')?.hidden)
  await page.unroute('**/pics/**')

  // 没开始收音不说「我在听」。
  await page.evaluate(() => {
    const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
    navigator.mediaDevices.getUserMedia = async (c) => {
      await new Promise((r) => setTimeout(r, 600))
      return real(c)
    }
  })
  await page.tap('#mic')
  await page.waitForTimeout(300)
  assert.equal(await page.innerText('#hint'), '')
  await page.waitForSelector('.listening')
  assert.equal(await page.innerText('#hint'), '我在听')
  await page.tap('#home')
  assert.equal(await page.locator('.listening,.thinking').count(), 0)

  await page.close()

  // 转屏：正在听、自己拼选到一半、口型图都不打断，词语也不重读，也不放动画。
  const turn = await open({ viewport: { width: 800, height: 1180 } }, '#/shi1')
  const rotate = async () => {
    await turn.setViewportSize({ width: 1180, height: 800 })
    await turn.setViewportSize({ width: 590, height: 900 })
    await turn.waitForTimeout(100)
    assert.equal(await turn.locator('.ghost').count(), 0)
  }
  await turn.tap('.guide')
  await turn.waitForSelector('dialog[open]')
  await rotate()
  assert.equal(await turn.locator('dialog[open]').count(), 1)
  await turn.tap('[data-close]')
  // 点到对比的那一行再变窄，整页要重排；声音接着放，亮着的还亮着。
  await turn.setViewportSize({ width: 1180, height: 800 })
  await listenToPlays(turn)
  await turn.tap('.cell[data-key="si1"]')
  await turn.waitForSelector('main .cell.playing[data-key="si1"]')
  await turn.setViewportSize({ width: 590, height: 900 })
  await turn.waitForSelector('main .tones + .row .cell.playing[data-key="si1"]', { timeout: 300 })
  await turn.waitForSelector('main .tone .playing', { state: 'attached', timeout: 300 })
  assert.deepEqual(await turn.evaluate(() => window.played), ['syl/si1.mp3'])
  await turn.tap('#mic')
  await turn.waitForSelector('.listening')
  await rotate()
  assert.equal(await turn.locator('.listening,.thinking').count(), 1)
  await turn.tap('#spell')
  await turn.tap('[data-head="sh"]')
  await rotate()
  assert.equal(await turn.locator('.chosen[data-head="sh"]').count(), 1)
  await turn.goto(url + '#/word/shi1-zi5')
  await turn.waitForSelector('.wordpage .playing')
  await turn.waitForFunction(() => !document.querySelector('.playing'))
  await listenToPlays(turn)
  await rotate()
  assert.deepEqual(await turn.evaluate(() => window.played), [])
  await turn.close()

  // 手机上选中框滑动时不被格子裁掉。
  const phone = await open({ viewport: { width: 390, height: 780 }, colorScheme: 'dark' }, '#/shi1')
  assert.deepEqual(
    await phone.evaluate(() =>
      [...document.querySelectorAll('.cell,.options button,.choices button')]
        .filter((b) => getComputedStyle(b).overflow !== 'visible')
        .map((b) => b.className),
    ),
    [],
  )
  await phone.close()

  // 减少动态效果：只许淡入淡出和变色。
  const calm = await open({ reducedMotion: 'reduce' })
  const moved = await calm.evaluate(async () => {
    const seen = new Set()
    const look = () => {
      for (const a of document.getAnimations())
        for (const f of a.effect.getKeyframes())
          for (const k of ['transform', 'scale', 'translate', 'rotate']) if (f[k] && f[k] !== 'none') seen.add(k)
    }
    for (const s of [
      '#examples [data-letter="十"]',
      '.cell[data-key="shi4"]',
      '[data-char="市"]',
      '.guide',
      '.choices button:not(.chosen)',
      '[data-close]',
      '#spell',
      '[data-head="sh"]',
      '#home',
    ]) {
      document.querySelector(s).click()
      look()
      await new Promise((r) => setTimeout(r, 40))
      look()
    }
    return [...seen]
  })
  assert.deepEqual(moved, [])
  await calm.close()
  assert.deepEqual(errors, [])
  console.log('动效：连点不残留、半路能接上、正在读的亮着、比一比能停、转屏不打断、减少动态效果不移动')
} finally {
  await browser.close()
  await server.close()
}
