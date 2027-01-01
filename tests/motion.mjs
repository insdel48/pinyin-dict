import { still } from './still.mjs'
// 动效的规矩：能打断、不残留、不移动版面、正在读的看得见、减少动态效果时不移动。
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { preview } from 'vite'
import { files } from './model-cache.mjs'
import { draw, ten, first, still } from './pen.mjs'
import { voice } from './voice.mjs'
const server = await preview({ preview: { host: '127.0.0.1', port: 0 } })
const url = server.resolvedUrls.local[0]
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM,
  args: [
    '--use-fake-device-for-media-stream',
    '--use-fake-ui-for-media-stream',
    '--use-file-for-fake-audio-capture=' + voice,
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
    // 点到了什么，出错时看得出是没点中还是点了没反应。
    window.taps = []
    document.addEventListener(
      'click',
      (e) => window.taps.push([e.target.closest('button')?.innerText ?? e.target.tagName, location.hash]),
      true,
    )
    window.watching = true
    const frame = () => {
      if (document.documentElement.scrollWidth > innerWidth) bad.add('横向溢出')
      const old = document.querySelectorAll('.ghost:not(.flyer)')
      if (old.length > 4) bad.add('旧画面堆积')
      for (const g of old) if (!g.inert) bad.add('旧画面能点')
      const seen = (el) => Number(getComputedStyle(el).opacity) > 0.15
      if (
        [...document.querySelectorAll('body > .ghost:not(.flyer)')].some(seen) &&
        [...document.querySelectorAll('body > main > *')].some(seen)
      )
        bad.add('新旧画面叠在一起')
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
  assert.deepEqual(
    await rush(page, [
      ['#write', 65],
      ['#home', 65],
      ['#write', 65],
    ]),
    [],
  )
  await still(page)
  await draw(page, ten)
  await first(page, '十')
  assert.deepEqual(
    await rush(page, [
      ['.matches button', 80],
      ['#back', 140],
      ['[data-clear]', 60],
      ['#home', 80],
    ]),
    [],
  )
  await still(page)
  assert.equal(await page.locator('.ghost,.pad,.matches').count(), 0)
  // 按下时键帽下沉，松开后回到原位。
  const button = page.locator('[data-head="sh"]')
  const start = await button.boundingBox()
  await button.hover()
  await page.mouse.down()
  await page.waitForFunction(
    (y) => document.querySelector('[data-head="sh"]').getBoundingClientRect().y === y + 4,
    start.y,
  )
  await page.mouse.move(1, 1)
  await page.mouse.up()
  await page.waitForFunction(
    (y) => document.querySelector('[data-head="sh"]').getBoundingClientRect().y === y,
    start.y,
  )
  // 孩子会连点。
  assert.deepEqual(
    await rush(page, [
      ['[data-head="sh"]', 30],
      ['[data-final="i"]', 30],
      ['[data-number="2"]', 60],
      ['.cell[data-key="shi1"]', 50],
      ['.cell[data-key="shi4"]', 70],
      ['[data-char="市"]', 40],
      ['[data-char="事"]', 30],
      ['.other[data-open="si4"]', 60],
      ['#home', 80],
      ['[data-head="sh"]', 30],
      ['[data-final="i"]', 30],
      ['[data-number="4"]', 40],
      ['#home', 60],
      ['[data-head="x"]', 30],
      ['[data-final="ing"]', 30],
      ['[data-number="1"]', 0],
    ]),
    [],
  )
  assert.equal(
    await page.innerText('main .grid'),
    '星',
    JSON.stringify(await page.evaluate(() => window.taps)),
  )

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
  for (const s of ['.exp[data-audio]', '.word[data-audio]']) {
    await page.tap(s)
    await page.waitForSelector(s + '.playing')
  }
  await page.tap('.grid')
  await page.waitForSelector('.cell.playing[data-key="shi1"]')
  await page.waitForSelector('.word.playing')
  assert.equal(await page.locator('.cell.playing').count(), 0)

  // 点词语，下面换成它的意思，上面不跳；再点一次或点大字，换回字的意思。
  await page.waitForSelector('.words [data-term]')
  const looks = () =>
    page.evaluate(() => [
      document.querySelectorAll('main .exps .exp:not([inert])').length,
      document.querySelector('main .exps .exp:not([inert])').innerText.replace(/[^\u4e00-\u9fff]/g, ''),
      document.querySelector('main .grid').getBoundingClientRect().height,
    ])
  if (await page.locator('.words [aria-pressed=true]').count()) await page.tap('.words [aria-pressed=true]')
  const plain = await looks()
  for (const undo of ['.words [data-term]:nth-child(2)', '.grid']) {
    await page.tap('.words [data-term]:nth-child(2)')
    const now = await looks()
    assert.equal(now[0], 1)
    assert.notEqual(now[1], plain[1])
    assert.equal(now[2], plain[2])
    await page.tap(undo)
    assert.deepEqual(await looks(), plain)
  }

  // 更多字：挑字、换声调都留在这一页，返回键直接回到原来的字。
  await page.tap('#more')
  await page.waitForSelector('.story .term')
  assert.deepEqual(
    await rush(page, [
      ['.chars button:nth-child(3)', 50],
      ['.tabs [data-key="shi4"]', 60],
      ['.chars button:nth-child(5)', 40],
      ['.chars button:nth-child(8)', 40],
    ]),
    [],
  )
  const picked = await page.innerText('.chars [aria-pressed=true]')
  assert.equal(await page.innerText('.story .grid'), picked)
  assert.equal(await page.innerText('.tabs .chosen'), 'shì')
  await page.goBack()
  await page.waitForFunction(() => document.querySelector('main .detail .grid')?.innerText === '师')
  await page.tap('#more')
  await page.tap('.chars button:nth-child(3)')
  await page.tap('#back')
  await page.waitForFunction(() => document.querySelector('main .detail .grid')?.innerText === '狮')
  // 页面上的返回也是真的退回去，再按返回不会又进「更多字」。
  await page.goBack()
  await page.waitForFunction(
    () => document.body.className !== 'result' || document.querySelector('.grid').innerText !== '狮',
  )
  assert.equal(await page.locator('.shelf').count(), 0)

  // 「更多字」里换字，旧的意思在原位淡掉。
  for (const [width, height] of [
    [1152, 620],
    [390, 780],
  ]) {
    await page.setViewportSize({ width, height })
    await page.goto('about:blank')
    await page.goto(url + '#/more/shi4/士')
    await page.waitForSelector('#mic:enabled')
    await still(page)
    const [before, after] = await page.evaluate(async () => {
      const boxes = (root) =>
        [root, ...root.querySelectorAll('.grid,.exp,.term')].map((e) => {
          const r = e.getBoundingClientRect()
          return [r.x, r.y, r.width, r.height].map(Math.round).join()
        })
      const story = document.querySelector('.story')
      story.scrollTop = 40
      const old = boxes(story)
      document.querySelector('.chars button:nth-child(3)').click()
      return [old, boxes(document.querySelector('.story.ghost'))]
    })
    // 高度带小数时取整会差一个像素。
    assert(
      after.every((r, i) => r.split(',').every((x, j) => Math.abs(x - before[i].split(',')[j]) <= 1)),
      '更多字换字 ' + width,
    )
  }
  await page.setViewportSize({ width: 1152, height: 620 })

  // 网慢，程序或字典还没到就点了：不能没反应，到了要照着做。
  for (const late of ['**/assets/index-*.js', '**/data/dict.json']) {
    const slow = await browser.newPage({ viewport: { width: 1152, height: 620 }, serviceWorkers: 'block' })
    slow.on('pageerror', (e) => errors.push(e.message))
    await slow.route('https://**', (r) => r.abort())
    let release
    const gate = new Promise((done) => (release = done))
    await slow.route(late, async (r) => {
      await gate
      await r.continue()
    })
    await slow.goto(url, { waitUntil: 'commit' })
    await slow.click('#write')
    release()
    await slow.waitForSelector('body.write', { timeout: 5000 }).catch(() => {
      throw new Error(late + ' 没到时点的「写一写」丢了：index.html 的按钮要先记 data-early')
    })
    await slow.close()
  }

  // 词语的意思晚到：收音的提示、滚到的位置、选中的词都不动；断网没取到，联网再取。
  {
    const slow = await browser.newPage({ viewport: { width: 1152, height: 620 }, serviceWorkers: 'block' })
    slow.on('pageerror', (e) => errors.push(e.message))
    for (const [name, asset] of Object.entries(files))
      await slow.route(asset.url, (r) =>
        r.fulfill({
          path: 'node_modules/.cache/model/' + name,
          headers: { 'Access-Control-Allow-Origin': '*' },
        }),
      )
    let down = true,
      release
    const gate = new Promise((done) => (release = done))
    await slow.route('**/data/words.json', async (r) => {
      if (down) return r.abort()
      await gate
      const data = await (await r.fetch()).json()
      // 留一个没有意思的词。
      delete data[Object.keys(data).find((k) => k.startsWith('老师|'))]
      await r.fulfill({ json: data })
    })
    await slow.goto(url + '#/more/shi4/士')
    await slow.waitForSelector('#mic:enabled')
    assert.equal(await slow.locator('.mean:not(:empty)').count(), 0)
    down = false
    await slow.evaluate(() => dispatchEvent(new Event('online')))
    await slow.click('#mic')
    await slow.waitForSelector('body.listening')
    const kept = () =>
      slow.evaluate(() => [
        document.body.classList.contains('listening') || document.body.classList.contains('thinking'),
        document.querySelector('.story').scrollTop,
        document.activeElement.querySelector('.name')?.innerText,
      ])
    await slow.evaluate(() => {
      document.querySelector('.story').scrollTop = 30
      document.querySelector('button.term:nth-child(2)').focus({ preventScroll: true })
    })
    const was = await kept()
    assert(was[0] && was[1] && was[2], String(was))
    release()
    await slow.waitForSelector('.mean:not(:empty)')
    assert.deepEqual(await kept(), was)
    await slow.goto(url + '#/shi1/师')
    await slow.click('.words [data-term]')
    await slow.click('.words .word:not([data-term])')
    assert.equal(await slow.locator('.words [aria-pressed=true]').count(), 0)
    assert.equal(await slow.locator('.exps .exp:not([inert])').count(), 1)
    await slow.close()
  }
  await page.goto(url + '#/shi1/师')

  // 比一比：触摸和键盘都能再点一次就停；停下马上重来，旧的一轮不影响新的。
  await page.goto(url + '#/shi1/师')
  await listenToPlays(page)
  const on = '#compare[aria-pressed=true]'
  for (const press of [() => page.tap('#compare'), () => page.press('#compare', 'Enter')]) {
    await press()
    await page.waitForSelector('.half .playing')
    await press()
    assert.equal(await page.locator('.playing,' + on).count(), 0)
  }
  await page.evaluate(() => (window.played = []))
  await page.tap('#compare')
  await page.waitForSelector('.half .playing')
  // 正好停在两个音之间。
  await page.waitForFunction(() => !document.querySelector('.half .playing'), null, { polling: 5 })
  await page.evaluate(() => {
    document.querySelector('#compare').click()
    document.querySelector('#compare').click()
  })
  await page.waitForTimeout(220)
  assert.equal(await page.locator(on).count(), 1)
  await page.waitForFunction(() => !document.querySelector('#compare[aria-pressed=true]'))
  assert.deepEqual(await page.evaluate(() => window.played), ['syl/shi1.mp3', 'syl/shi1.mp3', 'syl/si1.mp3'])

  // 离场的旧画面和原来的位置分毫不差，宽屏、竖屏、手机都一样。
  for (const [width, height] of [
    [1152, 620],
    [800, 1180],
    [390, 780],
  ]) {
    await page.setViewportSize({ width, height })
    for (const [hash, go] of [
      ['#/word/shi1-zi5', '.wordpage [data-letter="子"]'],
      ['#/word/shi1-zi5', '#home'],
      ['#/shi1/师', '#compare'],
      ['#/vs/shi1/si/师', '#back'],
      ['#/shi1/师', '#home'],
      ['#/spell', '[data-number="1"]'],
      ['#/shi1/师', '#more'],
      ['#/more/shi4/士', '#back'],
      ['#/more/shi4/士', '#home'],
    ]) {
      await page.goto('about:blank')
      await page.goto(url + hash)
      await page.waitForSelector('#mic:enabled', { state: hash.startsWith('#/vs') ? 'attached' : 'visible' })
      if (hash === '#/spell') {
        await page.tap('[data-head="sh"]')
        await page.tap('[data-final="i"]')
      }
      await still(page)
      const [before, after] = await page.evaluate((go) => {
        const boxes = (root) =>
          [
            ...root.querySelectorAll(
              '.card,.cell,.grid,.chars button,.term,.word,.exp,[data-open],[data-head],[data-final],[data-number],.half,.guide,[data-say],#compare',
            ),
          ].map((e) => {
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
  await page.goto(url + '#/word/shi1-zi5')
  await page.waitForFunction(() => !document.querySelector('.ghost'))
  const landed = await page.evaluate(async () => {
    document.querySelector('.wordpage [data-letter="狮"]').click()
    window.dispatchEvent(new Event('resize'))
    await new Promise(requestAnimationFrame)
    document
      .querySelector('main .detail')
      .getAnimations()
      .forEach((a) => a.finish())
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

  // 首页和结果页读一个音：只点一下，停口自己出结果，旧画面不和新画面叠着。
  for (const hash of ['', '#/ma1']) {
    const mic = await open({}, hash)
    assert.deepEqual(await rush(mic, [['#mic', 3500]]), [])
    await mic.waitForURL('**/#/shi1/*', { timeout: 6000 })
    // 光圈再大也不碰到旁边的字。
    await mic.goto('about:blank')
    await mic.goto(url)
    await mic.waitForSelector('#mic:enabled')
    await mic.tap('#mic')
    await mic.waitForSelector('.listening')
    const gap = await mic.evaluate(() => {
      const m = document.querySelector('#mic'),
        r = m.getBoundingClientRect()
      const swell = 1.02 + Number(getComputedStyle(m).getPropertyValue('--swell'))
      return (
        document.querySelector('#hint').getBoundingClientRect().left -
        (r.left + r.width / 2 + r.width * 0.6 * swell)
      )
    })
    assert(gap >= 0, '光圈压到字 ' + gap)
    await mic.close()
  }

  await page.close()

  // 转屏：正在听、首页拼到一半、口型图都不打断，词语也不重读，也不放动画。
  const turn = await open({ viewport: { width: 800, height: 1180 } }, '#/shi1')
  const rotate = async () => {
    await turn.setViewportSize({ width: 1180, height: 800 })
    await turn.setViewportSize({ width: 590, height: 900 })
    await turn.waitForTimeout(100)
    assert.equal(await turn.locator('.ghost').count(), 0)
  }
  await turn.tap('#compare')
  await turn.tap('.guide')
  await turn.waitForSelector('dialog[open]')
  await rotate()
  assert.equal(await turn.locator('dialog[open]').count(), 1)
  await turn.tap('[data-close]')
  await turn.tap('#back')
  // 点相似音再变窄，整页要重排；声音接着放，亮着的还亮着。
  await turn.setViewportSize({ width: 1180, height: 800 })
  await listenToPlays(turn)
  await turn.tap('.other[data-open="si1"]')
  await turn.waitForSelector('main .cell.playing[data-key="si1"]')
  await turn.setViewportSize({ width: 590, height: 900 })
  await turn.waitForSelector('main .board .cell.playing[data-key="si1"]', { timeout: 300 })
  await turn.waitForSelector('main .tone .playing', { state: 'attached', timeout: 300 })
  assert.deepEqual(await turn.evaluate(() => window.played), ['syl/si1.mp3'])
  await turn.tap('#mic')
  await turn.waitForSelector('.listening')
  await rotate()
  assert.equal(await turn.locator('.listening,.thinking').count(), 1)
  await turn.tap('#home')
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
          for (const k of ['transform', 'scale', 'translate', 'rotate'])
            if (f[k] && f[k] !== 'none') seen.add(k)
    }
    for (const s of [
      '[data-head="sh"]',
      '[data-final="i"]',
      '[data-number="2"]',
      '.cell[data-key="shi4"]',
      '[data-char="市"]',
      '.words [data-term]',
      '#more',
      '.chars button:nth-child(6)',
      '#back',
      '#compare',
      '.guide',
      '.choices button:not(.chosen)',
      '[data-close]',
      '#back',
      '#home',
      '[data-head="sh"]',
      '[data-final="en"]',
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
