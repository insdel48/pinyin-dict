// 每个字的字页和「更多字」都看一遍。
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { files } from './model-cache.mjs'
import { draw, lion, ten, scribble, first, still } from './pen.mjs'
import { preview } from 'vite'

const server = await preview({ preview: { host: '127.0.0.1', port: 0 } })
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM })
try {
  const url = server.resolvedUrls.local[0]
  await checkWriting(browser, url)
  await checkEntries(browser, url)
  await checkMore(browser, url)
  console.log('每个字的字页和「更多字」都放得下')
} finally {
  await browser.close()
  await server.close()
}

async function checkEntries(browser, url) {
  const one = async ([width, height, min]) => {
    const page = await browser.newPage({ serviceWorkers: 'block', reducedMotion: 'reduce' })
    await page.route('https://**', (r) => r.abort())
    await page.goto(url + '#/shi1')
    await page.waitForSelector('.words [data-term]')
    await page.evaluate(async () => {
      await document.fonts.ready
    })
    await page.setViewportSize({ width, height })
    const result = await page.evaluate(async (min) => {
      const dict = await (await fetch('data/dict.json')).json()
      const errors = {},
        sizes = {}
      const check = (ok, k, why) => {
        if (!ok) {
          const group = (errors[why] ??= { count: 0, examples: [] })
          group.count++
          if (group.count < 5) group.examples.push(k)
        }
      }
      const rect = (el) => el.getBoundingClientRect()
      const $ = (s) => document.querySelector(s)
      for (const id of Object.keys(dict.entries)) {
        const [c, k] = id.split('|')
        history.replaceState({}, '', '#/' + k + '/' + c)
        window.onpopstate()
        const panel = $('main'),
          detail = rect($('.detail')),
          hero = rect($('.hero')),
          near = rect($('.near')),
          box = rect(panel),
          board = rect($('.board')),
          exp = $('.exp'),
          words = $('.words'),
          grid = $('.grid')
        const size = getComputedStyle(exp).fontSize
        sizes[size] = (sizes[size] ?? 0) + 1
        check(grid.textContent === c, id, 'selection')
        if (innerWidth === 800) check(box.bottom >= rect($('#dock')).top - 1, id, 'portrait fill')
        if ($('.picture img') && innerWidth === 1152) check(rect($('.picture img')).width >= 109, id, 'image')
        if (innerWidth === 800 && $('.picture img')) check(rect($('.picture img')).width >= 149, id, 'image')
        if (innerWidth > 600) {
          check(
            parseFloat(getComputedStyle($('.letters button')).fontSize) >= 42 &&
              parseFloat(getComputedStyle($('.cell .py')).fontSize) >= 34,
            id,
            'single row',
          )
        }
        check(
          document.documentElement.scrollWidth <= innerWidth &&
            document.documentElement.scrollHeight <= innerHeight,
          id,
          'page',
        )
        check(
          (innerWidth === 1152
            ? board.right - parseFloat(getComputedStyle($('.board')).paddingRight) <= rect($('#mic')).left
            : box.bottom <= rect($('#dock')).top + 1) &&
            detail.bottom <= board.top &&
            near.bottom <= board.top &&
            panel.scrollWidth <= panel.clientWidth + 1,
          id,
          'detail',
        )
        check(
          rect(grid).top >= hero.top &&
            rect(grid).bottom <= rect($('.letters')).top &&
            (innerWidth === 1152
              ? hero.right <= rect(words).left
              : rect($('.letters')).bottom <= rect(words).top),
          id,
          'grid',
        )
        check(words.scrollWidth <= words.clientWidth + 1, id, 'terms')
        for (const el of panel.querySelectorAll('rt'))
          check(parseFloat(getComputedStyle(el).fontSize) >= min, id, 'ruby')
        for (const el of panel.querySelectorAll('button,.word,.exp')) {
          const r = rect(el)
          if (el.matches('.exp')) check(r.bottom <= near.top, id, 'explanation overlaps similar sounds')
          if (el.matches('.other,#compare'))
            check(r.left >= near.left && r.right <= near.right + 1, id, 'similar sounds')
          check(
            (r.left >= box.left && r.right <= box.right && r.bottom <= box.bottom && r.top >= box.top) ||
              el.hasAttribute('data-char'),
            id,
            'outside',
          )
          check(r.width >= 56 && r.height >= 56, id, 'size')
          check(
            el.scrollWidth <= el.clientWidth + 2 && el.scrollHeight <= el.clientHeight + 2,
            id,
            'overflow ' + el.className,
          )
        }
        for (const el of document.querySelectorAll('.board button,.hero button')) {
          if (!el.offsetWidth) continue
          const r = rect(el)
          check(r.width >= 56 && r.height >= 56, id, 'button')
          const text = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
          while (text.nextNode()) {
            const range = new Range()
            range.selectNodeContents(text.currentNode)
            for (const t of range.getClientRects())
              if (t.width)
                check(
                  t.left >= r.left - 1 &&
                    t.right <= r.right + 1 &&
                    t.top >= r.top - 1 &&
                    t.bottom <= r.bottom + 1,
                  id,
                  'text ' + el.className,
                )
          }
        }
        const picture = $('.picture')
        check(
          rect(picture).left >= rect(grid).right - 1 &&
            rect(picture).top >= hero.top &&
            rect(picture).bottom <= hero.bottom &&
            rect(picture).right <= hero.right + 1,
          id,
          'picture',
        )
        check(rect($('.exp rt')).top >= rect(words).bottom - 1, id, 'annotation')
        check(
          board.bottom <= box.bottom + 1 && $('.board').scrollWidth <= $('.board').clientWidth + 1,
          id,
          'board',
        )
      }
      return { sizes, errors, count: Object.keys(dict.entries).length }
    }, min)
    console.log(width, height, JSON.stringify(result))
    assert.deepEqual(result.errors, {})
    await page.close()
  }
  await Promise.all(
    [
      [1152, 620, 14],
      [800, 1180, 16],
      [390, 780, 14],
    ].map(one),
  )
}

/** 「更多字」：每个字都看一遍，不横向溢出、不小于手指、选中的字看得见。 */
async function checkMore(browser, url) {
  await Promise.all(
    [
      [1152, 620],
      [800, 1180],
      [390, 780],
    ].map(async ([width, height]) => {
      const page = await browser.newPage({
        viewport: { width, height },
        serviceWorkers: 'block',
        reducedMotion: 'reduce',
      })
      await page.route('https://**', (r) => r.abort())
      await page.goto(url + '#/more/shi1')
      await page.waitForFunction(() => document.querySelector('.mean')?.textContent)
      const errors = await page.evaluate(async () => {
        await document.fonts.ready
        const dict = await (await fetch('data/dict.json')).json()
        const errors = {}
        const $ = (s) => document.querySelector('body > main ' + s)
        for (const id of Object.keys(dict.entries)) {
          const [c, k] = id.split('|')
          const check = (ok, why) => {
            if (!ok) (errors[why] ??= []).length < 5 && errors[why].push(id)
          }
          history.replaceState({}, '', '#/more/' + k + '/' + c)
          window.onpopstate()
          check(
            $('.story .grid').textContent === c && $('.chars [aria-pressed=true]').textContent === c,
            '选中的字',
          )
          check(document.documentElement.scrollWidth <= innerWidth, '页面横向溢出')
          check(document.documentElement.scrollHeight <= innerHeight, '页面纵向溢出')
          check(
            $('.story').getBoundingClientRect().bottom <=
              document.querySelector('#dock').getBoundingClientRect().top + 1,
            '被麦克风挡住',
          )
          for (const el of $('.story').querySelectorAll('.term,.name,.mean,.exp'))
            check(
              el.scrollWidth <= el.clientWidth + 2 ||
                (el.tagName === 'SPAN' && getComputedStyle(el).display === 'inline'),
              '放不下 ' + el.className,
            )
          for (const el of $('.story').querySelectorAll('.mean')) check(el.textContent, '词语没有意思')
          for (const el of document.querySelectorAll('body > main button')) {
            if (!el.offsetWidth) continue
            const r = el.getBoundingClientRect()
            check(r.width >= 56 && r.height >= 56, '按钮太小')
          }
        }
        return errors
      })
      assert.deepEqual(errors, {}, width + '')
      await page.close()
    }),
  )
}

async function checkWriting(browser, url) {
  const page = await browser.newPage({ serviceWorkers: 'block', hasTouch: true })
  for (const [name, asset] of Object.entries(files))
    await page.route(asset.url, (r) =>
      r.fulfill({
        path: 'node_modules/.cache/model/' + name,
        headers: { 'Access-Control-Allow-Origin': '*' },
      }),
    )
  let release
  const gate = new Promise((resolve) => (release = resolve))
  await page.route('**/data/strokes.bin', async (r) => {
    await gate
    await r.continue()
  })
  await page.goto(url)
  await page.waitForSelector('#mic:enabled')
  const speak = await page.locator('#speak').boundingBox()
  const write = await page.locator('#write').boundingBox()
  await page.mouse.click((speak.x + speak.width + write.x) / 2, speak.y + speak.height / 2)
  assert.equal(await page.locator('body').getAttribute('class'), 'home')
  await page.click('#write')
  await still(page)
  // 字库还在路上就能写。第二个触点移动时只记录第一根手指。
  const cdp = await page.context().newCDPSession(page)
  const box = await page.locator('.pad').boundingBox()
  const finger = (id, x, y, radius = 6) => ({
    id,
    x: box.x + x * box.width,
    y: box.y + y * box.height,
    radiusX: radius,
    radiusY: radius,
  })
  const touch = (type, ...touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints })
  await touch('touchStart', finger(1, 0.15, 0.44))
  await touch('touchStart', finger(1, 0.15, 0.44), finger(2, 0.2, 0.75, 40))
  await touch('touchMove', finger(1, 0.85, 0.44), finger(2, 0.7, 0.75, 40))
  await touch('touchEnd')
  await draw(page, ten.slice(1))
  assert.equal(await page.locator('polyline').count(), 2)
  release()
  await first(page, '十')
  // 手掌先压住不放，第二根手指仍能写。反向写横和竖，避免只测顺笔。
  await page.click('[data-clear]')
  const palm = finger(1, 0.2, 0.75, 40)
  await touch('touchStart', palm)
  assert.equal(await page.locator('polyline').count(), 0)
  await touch('touchStart', palm, finger(2, 0.85, 0.44))
  await touch('touchMove', palm, finger(2, 0.15, 0.44))
  assert.equal(await page.locator('polyline').count(), 1)
  await touch('touchEnd')
  await draw(page, [ten[1].slice().reverse()])
  await first(page, '十')
  await page.setViewportSize({ width: 800, height: 1180 })
  await first(page, '十')
  assert.equal(await page.locator('polyline').count(), 2)
  await page.click('#home')
  for (const [width, height] of [
    [1152, 720],
    [1152, 620],
    [800, 1180],
    [390, 780],
    [360, 640],
    [720, 1152],
    [390, 844],
    [390, 720],
  ]) {
    await page.setViewportSize({ width, height })
    for (const colorScheme of ['light', 'dark']) {
      await page.emulateMedia({ colorScheme })
      const save = async (name) => {
        await still(page)
        if (
          process.argv[2] &&
          ((colorScheme === 'light' && ![844, 1152].includes(height) && !(width === 390 && height === 720)) ||
            (width === 1152 && height === 720) ||
            (width === 390 && height === 780))
        )
          await page.screenshot({
            path: process.argv[2] + '/' + width + 'x' + height + '-' + colorScheme + '-' + name + '.png',
          })
      }
      await save('首页')
      const a = await page.locator('#speak').boundingBox(),
        b = await page.locator('#write').boundingBox()
      assert(
        a.height === b.height &&
          a.height >= 56 &&
          a.x >= 0 &&
          a.x + a.width < b.x &&
          Math.abs(a.x + b.x + b.width - width) < 1,
      )
      assert(
        await page.evaluate(() =>
          ['#hint', '#write', '#speak'].every((s) => {
            const el = document.querySelector(s)
            return el.scrollWidth <= el.clientWidth + 1
          }),
        ),
      )
      await page.click('#write')
      await save('空白')
      assert((await page.isDisabled('[data-undo]')) && (await page.isDisabled('[data-clear]')))
      const pad = await page.locator('.pad').boundingBox()
      assert(Math.abs(pad.width - pad.height) < 1)
      const tools = await page.locator('.writing div').boundingBox()
      assert(Math.abs(tools.x - pad.x) < 1 && Math.abs(tools.width - pad.width) < 1)
      await draw(page, lion.slice(0, 5))
      await page.waitForSelector('.matches [data-letter="狮"]')
      await save('半字')
      await draw(page, lion.slice(5))
      await first(page, '狮')
      await save('狮')
      if (height > width) {
        const top = await page.locator('.matches button:first-child').boundingBox()
        const glyph = await page.locator('.matches button:first-child span:last-child').boundingBox()
        assert(top.y + top.height - glyph.y - glyph.height >= 4, '首选字底部要留出空隙')
      }
      const list = await page.locator('.matches').boundingBox()
      assert(width > height ? list.x >= pad.x + pad.width : list.y >= pad.y + pad.height)
      assert.deepEqual(
        await page.evaluate(() =>
          [...document.querySelectorAll('body > main button,#home')]
            .filter((el) => {
              const r = el.getBoundingClientRect()
              return (
                r.width < 56 ||
                r.height < 56 ||
                r.x < 0 ||
                r.y < 0 ||
                r.bottom > innerHeight ||
                r.right > innerWidth ||
                el.scrollWidth > el.clientWidth + 1 ||
                el.scrollHeight > el.clientHeight + 1
              )
            })
            .map((el) => el.innerText),
        ),
        [],
        width + 'x' + height,
      )
      await page.click('[data-clear]')
      await draw(page, scribble)
      await page.waitForFunction(() => document.querySelector('.matches').textContent === '没找到，重写试试')
      await save('没找到')
      await page.click('#home')
    }
  }
  await page.close()
  console.log('写一写：延迟加载、双指、转屏、八种尺寸深浅色通过')
}
