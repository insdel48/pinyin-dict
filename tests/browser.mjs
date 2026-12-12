// 先构建并启动 vite preview，再运行。截图目录由调用方传入。
import { chromium } from 'playwright'
import { resolve } from 'node:path'
import { mkdir } from 'node:fs/promises'
import assert from 'node:assert/strict'
const url = 'http://localhost:4173/pinyin-dict/'
const dir = process.argv[2]
if (dir) await mkdir(dir, { recursive: true })
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM,
  args: [
    '--use-fake-device-for-media-stream',
    '--use-fake-ui-for-media-stream',
    '--use-file-for-fake-audio-capture=' + resolve('tests/fixtures/shi1.wav'),
  ],
})
try {
  const page = await browser.newPage({ viewport: { width: 1152, height: 720 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const shot = async (name) => {
    if (!dir) return
    await page.evaluate(() => document.fonts.ready)
    await page.screenshot({ path: resolve(dir, name + '.png') })
  }
  await page.addInitScript(() => {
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
      const name = (await caches.keys()).find((x) => x.startsWith('pinyin-'))
      return (await (await caches.open(name)).keys()).map(
        (r) => decodeURI(r.url).split('/pinyin-dict/')[1],
      )
    })
  await page.goto(url)
  await page.waitForSelector('#mic:enabled')
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true))
  const first = await cached()
  for (const path of [
    'index.html',
    'model/encoder.onnx',
    'data/dict.json',
    'data/audio.json',
    'pics/lion.webp',
    'audio/syl/shi1.mp3',
  ])
    assert(first.includes(path), path)
  assert(!first.some((x) => /^audio\/(word|exp)\//.test(x)))
  await page.click('#mic')
  await page.waitForSelector('.listening')
  await shot('listening')
  await page.waitForURL('**/#/shi1/*', { timeout: 9000 })
  await page.waitForSelector('.chosen[data-key="shi1"]')
  await page.waitForTimeout(750)
  await shot('mic-shi1')
  await page.waitForFunction(() => window.played.length >= 2, null, { timeout: 5000 })
  assert.deepEqual(await recorded(), ['syl/shi1.mp3', 'word/狮子-shī-zi.mp3'])
  await page.click('.exp')
  await page.waitForFunction(() => window.played.length >= 3)
  const listened = await cached()
  assert(listened.includes('audio/exp/狮-shi1.mp3'))
  assert(listened.includes('audio/word/狮子-shī-zi.mp3'))
  assert(!listened.includes('audio/word/古诗-gǔ-shī.mp3'))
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
  await page.context().setOffline(true)
  await page.reload()
  await page.waitForSelector('#mic:enabled')
  assert.equal(await page.innerText('#status'), '离线可用')
  assert(await page.evaluate(() => crossOriginIsolated))
  await page.click('.word[data-audio]')
  await page.waitForFunction(() => window.played.length > 0, null, { timeout: 3000 })
  assert.equal((await recorded())[0], 'word/狮子-shī-zi.mp3')
  await page.click('.cell[data-key="shi1"]')
  await page.waitForSelector('.tone .playing', { state: 'attached', timeout: 3000 })
  await page.click('[data-char="师"]')
  await page.goBack()
  await page.waitForSelector('.grid')
  await page.waitForTimeout(220)
  await shot('offline')
  await page.click('#spell')
  await page.click('[data-head="zh"]')
  assert(await page.isDisabled('[data-final="in"]'))
  await page.click('[data-head="zh"]')
  assert(await page.isEnabled('[data-final="in"]'))
  for (const s of ['[data-head="zh"]', '[data-final="ang"]', '[data-number="3"]']) await page.click(s)
  assert.equal(await page.innerText('.grid'), '长')
  assert((await page.innerText('.words')).includes('大'))
  await page.goto(url + '#/chang2/长')
  await page.waitForSelector('.chosen[data-key="chang2"]')
  assert((await page.innerText('.words')).includes('短'))
  await page.click('#compare')
  for (const n of [1, 2, 3, 4])
    await page.waitForSelector('.cell.playing[data-key="chang' + n + '"]', { timeout: 4000 })
  assert.deepEqual(
    (await recorded()).slice(-4),
    [1, 2, 3, 4].map((n) => 'syl/chang' + n + '.mp3'),
  )
  await page.goto(url + '#/word/shi1-zi5')
  await page.click('.wordpage button:nth-child(2)')
  assert.equal(await page.innerText('.grid'), '子')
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
  assert.equal(await page.innerText('.grid'), '狮')
  await shot('silent')
  await page.evaluate(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      throw new DOMException('test', 'NotAllowedError')
    }
  })
  await page.click('#mic')
  await page.waitForSelector('dialog[open]')
  await shot('denied')
  await page.keyboard.press('Escape')
  if (dir)
    for (const [width, height] of [
      [1152, 720],
      [720, 1152],
      [390, 844],
      [1152, 620],
    ])
      for (const colorScheme of ['light', 'dark']) {
        await page.setViewportSize({ width, height })
        await page.emulateMedia({ colorScheme })
        const suffix = '-' + width + 'x' + height + '-' + colorScheme
        for (const [name, path] of [
          ['home', ''],
          ['shi', 'shi1/狮'],
          ['shen', 'shen1/身'],
          ['xing', 'xing1/星'],
          ['lao', 'lao3/老'],
          ['word', 'word/shi1-zi5'],
          ['spell', 'spell'],
        ]) {
          await page.goto(url + '#/' + path)
          await page.waitForTimeout(160)
          await shot(name + suffix)
          const box = await page.locator('#mic').boundingBox()
          assert(Math.abs(box.x + box.width / 2 - width / 2) < 1)
          if (width === 1152 && ['shi', 'shen', 'lao', 'xing'].includes(name)) {
            const left = await page.locator('.board').boundingBox(),
              right = await page.locator('.detail').boundingBox()
            assert.equal(left.height, right.height)
            const end = await page.locator('.exp').boundingBox()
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
          const issues = await page.evaluate(() => ({
            width: document.body.scrollWidth,
            height: document.body.scrollHeight,
            small: [...document.querySelectorAll('button')]
              .filter((x) => x.offsetWidth && (x.offsetWidth < 56 || x.offsetHeight < 56))
              .map((x) => x.innerText),
          }))
          assert(issues.width <= width, JSON.stringify(issues))
          if (width === 1152) assert(issues.height <= height, name + JSON.stringify(issues))
          assert.deepEqual(issues.small, [])
          if (name === 'shi') {
            await page.locator('.guide').first().click()
            await shot('mouth' + suffix)
            await page.click('[data-kind="s"]')
            await page.keyboard.press('Escape')
          }
        }
      }
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
