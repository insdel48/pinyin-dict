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
  await page.goto(url)
  await page.waitForSelector('#mic:enabled')
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true))
  await page.click('#mic')
  await page.waitForSelector('.listening')
  await shot('listening')
  await page.waitForURL('**/#/shi1/*', { timeout: 9000 })
  await page.waitForSelector('.chosen[data-key="shi1"]')
  await page.waitForTimeout(750)
  await shot('mic-shi1')
  console.log('麦克风', decodeURI(page.url()))
  await page.context().setOffline(true)
  await page.reload()
  await page.waitForSelector('#mic:enabled')
  assert.equal(await page.innerText('#status'), '离线可用')
  assert(await page.evaluate(() => crossOriginIsolated))
  await page.click('.cell[data-key="shi1"]')
  await page.waitForSelector('.tone .playing', { state: 'attached', timeout: 3000 })
  await page.click('[data-char="师"]')
  await page.goBack()
  await page.waitForSelector('.grid')
  await shot('offline')
  await page.click('#spell')
  for (const s of ['[data-head="zh"]', '[data-final="zhang"]', '[data-open="zhang3"]'])
    await page.click(s)
  assert.equal(await page.innerText('.grid'), '长')
  assert((await page.innerText('.words')).includes('大'))
  await page.goto(url + '#/chang2/长')
  await page.waitForSelector('.chosen[data-key="chang2"]')
  assert((await page.innerText('.words')).includes('短'))
  await page.goto(url + '#/word/shi1-zi5')
  await page.click('.wordpage button:nth-child(2)')
  assert.equal(await page.innerText('.grid'), '子')
  await page.click('#home')
  await page.click('#mic')
  await page.waitForURL('**/#/shi1/*', { timeout: 9000 })
  console.log('断网重开、播放、自己拼、多音字、词语、离线识别通过')
  await page.context().setOffline(false)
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
          ['word', 'word/shi1-zi5'],
          ['spell', 'spell'],
        ]) {
          await page.goto(url + '#/' + path)
          await page.waitForTimeout(160)
          await shot(name + suffix)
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
