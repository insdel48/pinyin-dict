// 每个字的字页和「更多字」都看一遍。
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { preview } from 'vite'

const server = await preview({ preview: { host: '127.0.0.1', port: 0 } })
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM })
try {
  const url = server.resolvedUrls.local[0]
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
