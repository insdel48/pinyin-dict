import { connect, firstFetch } from './offline'
import { duration, enter, fly, glide, leave, leaveInside, clearGhosts, pick, reduced, seen, shake } from './motion'
import { listen, load } from './asr'
import { unclear, uncertain, type Result } from './asr/decode'
import { base, tone, wordIndex, matchWords, wordKey, expKey, type Dict } from './data/keys'
import { paint, similar, contrasts } from './data/sounds'
import { mouth } from './mouth'
import { copy, tip } from './copy'
import { Player, comparison, syllablePath } from './playback'
import { manual, matches, split, type Selection } from './spell'
let selection: Selection = {}
const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector<T>(s)!
const main = $('main'),
  mic = $<HTMLButtonElement>('#mic'),
  hint = $('#hint'),
  status = $('#status'),
  dialog = $<HTMLDialogElement>('dialog')
const compare = $<HTMLButtonElement>('#compare'),
  others = $('#others')
$('#home').ariaLabel = copy.home
mic.ariaLabel = copy.mic
const root = import.meta.env.BASE_URL
const speaker =
  '<svg width="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 9h4l5-5v16l-5-5H3z"/><path class="wave" d="M16 8q4 4 0 8"/><path class="wave" d="M19 5q7 7 0 14"/></svg>'
compare.innerHTML = speaker + copy.compare
let dict: Dict,
  bases: Set<string>,
  words: Map<string, string[]>,
  key = '',
  char = '',
  anchor = '',
  rows: string[] = [],
  ready = false
let active: ReturnType<typeof listen> | undefined
const part = <T extends HTMLElement = HTMLElement>(s: string) => main.querySelector<T>(s)
// 麦克风旁的提示。字变了才淡入，百分比原地更新。
function say(text: string, percent = '') {
  const same = hint.dataset.text === text && !!hint.childNodes.length
  hint.dataset.text = text
  if (!same) {
    hint.textContent = text
    if (text) enter([hint], 'translateY(4px)')
  }
  if (!percent) return
  let n = hint.querySelector('.percent')
  if (!n) {
    n = document.createElement('span')
    n.className = 'percent'
    hint.append(n)
  }
  n.textContent = ' ' + percent
}
const syl = (k: string) => (Object.hasOwn(dict.syllables, k) ? dict.syllables[k] : undefined)
function ruby(text: string, p: string) {
  const marks = p.split(/\s+/)
  return [...text]
    .map((c, i) => (c === marks[i] ? c : `<ruby>${c}<rt>${marks[i] ?? ''}</rt></ruby>`))
    .join('')
}
function speech(path: string, content: string, cls: string) {
  return player.media.has(path.normalize())
    ? `<button class="${cls}" data-audio="${path}"><span>${cls === 'exp' ? content.replace(/<ruby>(?:(?!<ruby>).)*$/, '<span class="tail">$&' + speaker + '</span>') + '</span>' : content + '</span>' + speaker}</button>`
    : `<div class="${cls}"><span>${content}</span></div>`
}
const player = new Player(() => !!active || document.hidden)
const reading = (on: boolean) => compare.setAttribute('aria-pressed', String(on))
const silence = () => {
  player.stop()
  reading(false)
}
function pronounce(k: string, withWord = false) {
  const paths = [syllablePath(k)]
  const word = dict.entries[char + '|' + k]?.w[0]
  if (withWord && word) paths.push('audio/word/' + wordKey(...word) + '.mp3')
  void player.play(...paths)
}
const paths = ['M8 9H72', 'M8 33L72 8', 'M8 22Q28 40 38 33L72 6', 'M8 7L72 34']
const contour = (i: number) =>
  `<svg class="tone" viewBox="0 0 80 40" role="img" aria-label="${copy.tone(i + 1)}"><path id="line${i + 1}" d="${paths[i]}"/><circle r="6"/></svg>`
function row(s: string) {
  const kinds = contrasts(s)
  return `<div class="row" data-row="${s}">
 <div class="guides">${kinds.map((k) => `<button class="guide" data-guide="${k}">${mouth(k)}<span class="sound ${k}">${tip(k)[0]}</span></button>`).join('')}</div>
 ${paths
   .map((_, i) => {
     const k = s + (i + 1),
       c = syl(k)?.c ?? []
     return `<button class="cell ${!c.length ? 'empty' : ''} ${k === key ? 'chosen' : ''}" data-key="${k}" ${syl(k) ? '' : 'disabled'}><span class="py" data-size="${s.length}">${paint(k)}</span><span>${c
       .slice(0, rows.length === 1 ? 6 : rows.length <= 2 ? 4 : 2)
       .map((x) => '<i>' + x + '</i>')
       .join('')}</span></button>`
   })
   .join('')}</div>`
}
function board() {
  return `<section class="board card" data-count="${rows.length}" style="--rows:${rows.length}"><div class="tones"><span></span>${paths.map((_, i) => contour(i)).join('')}</div>
 ${rows.map(row).join('')}
 <div class="alternatives">${rows
   .slice(1)
   .map((s) => `<button class="py" data-switch="${s}">${paint(s)}</button>`)
   .join('')}</div></section>`
}
function detail() {
  const entry = dict.entries[char + '|' + key]
  if (!entry && char)
    return `<div class="hero solo"><button class="grid" data-read><span>${char}</span></button><button class="py" data-key="${key}">${paint(key)}${player.media.has(syllablePath(key)) ? speaker : ''}</button></div>`
  if (!entry)
    return `<button class="py solo" data-key="${key}">${paint(key)}${player.media.has(syllablePath(key)) ? speaker : ''}</button>`
  const { pic, w, e, ep } = entry
  return `<div class="letters">${syl(key)!
    .c.map((c) => `<button data-char="${c}" aria-pressed="${c === char}">${c}</button>`)
    .join('')}</div>
 <div class="hero"><button class="grid" data-read><span>${char}</span></button><div class="picture"><button class="py" data-key="${key}">${paint(key)}${player.media.has(syllablePath(key)) ? speaker : ''}</button>${pic ? `<button data-read><img alt="${char}" src="${root}pics/${pic}.webp"></button>` : ''}</div></div>
 <div class="words">${w
   .slice(0, 3)
   .map(([word, p]) => speech('audio/word/' + wordKey(word, p) + '.mp3', ruby(word, p), 'word'))
   .join('')}</div>
 ${speech('audio/exp/' + expKey(char, key, e) + '.mp3', ruby(e, ep), 'exp')}`
}
type Phrase = { path: string; word: string }
const backWord = $('#backWord')
function setHash(path: string, origin = '', phrase?: Phrase) {
  history.pushState({ origin, phrase }, '', '#/' + path)
  render()
}
function select(k: string, c = syl(k)?.c[0], origin = anchor, phrase?: Phrase) {
  if (syl(k)) setHash(c ? k + '/' + c : k, origin, phrase)
}
// 新内容从点的那个方向过来：往右点，就从右边进来。
const toward = (from: Element | null, to: Element | null) => {
  if (!from || !to || from === to) return 'none'
  const a = seen(from),
    b = seen(to)
  const step = (n: number) => (Math.abs(n) < 4 ? 0 : Math.sign(n) * 14)
  return `translate(${step(b.x - a.x)}px,${step(b.y - a.y)}px)`
}
function resultPage(k: string, c: string, still: boolean) {
  const old = key,
    oldChar = char,
    prev = rows,
    was = part('.board')
  key = k
  const phrase = history.state?.phrase as Phrase | undefined
  char =
    syl(k)!.c.includes(c) || (phrase?.word.includes(c) && /^\p{Script=Han}$/u.test(c))
      ? c
      : (syl(k)!.c[0] ?? '')
  anchor = history.state?.origin || base(k)
  const choices = similar(anchor, bases)
  if (!choices.includes(base(k))) anchor = base(k)
  rows = similar(anchor, bases)
  if (matchMedia('(max-width:600px)').matches && rows[0] !== base(k)) rows = similar(k, bases)
  const fresh = !was || prev.join() !== rows.join()
  if (fresh) {
    if (was && !still) leave(main, 'result')
    main.innerHTML = board() + '<section class="detail card"></section>'
    fillDetail()
    if (!still) enter([part('.board'), part('.detail')], 'translateY(16px)', duration.move, duration.exit / 3)
    return
  }
  const panel = part('.detail')!
  const letters = panel.querySelector('.letters')
  const chosen = () => (old === k ? letters?.querySelector('[aria-pressed=true]') : part('.chosen')) ?? null
  if (old === k && (oldChar === char || !letters || !dict.entries[char + '|' + k])) {
    if (oldChar !== char) fillDetail()
    return
  }
  const from = chosen(),
    grid = panel.querySelector('.grid'),
    sound = panel.querySelector('.picture .py'),
    places = [grid && seen(grid), old === k && sound && seen(sound)]
  if (!still) leaveInside(panel, '.words')
  if (old === k) {
    // 同一个音换字：字条不动，只有选中框滑过去。
    pick(letters!, '[aria-pressed=true]', () =>
      letters!
        .querySelectorAll('button')
        .forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.char === char))),
    )
    const next = document.createElement('template')
    next.innerHTML = detail()
    for (const part of ['.hero', '.words', '.exp'])
      panel.querySelector(part)!.replaceWith(next.content.querySelector(part)!)
    pictures()
    reveal(true)
    fitDetail()
  } else {
    pick(main, '.chosen', () =>
      main.querySelectorAll('.cell').forEach((b) => b.classList.toggle('chosen', b.getAttribute('data-key') === key)),
    )
    fillDetail()
  }
  if (still) return
  const way = toward(from, chosen())
  const now = panel.querySelector('.grid')
  if (places[0] && now) glide(now, places[0], undefined, duration.swap)
  const spoken = panel.querySelector('.picture .py')
  if (places[1] && spoken) glide(spoken, places[1], undefined, duration.swap)
  enter(
    [
      old === k ? null : panel.querySelector('.letters'),
      panel.querySelector('.grid span'),
      old === k ? panel.querySelector('.picture [data-read]') : panel.querySelector('.picture'),
      panel.querySelector('.words'),
      panel.querySelector('.exp'),
      panel.querySelector('.solo'),
    ],
    way,
  )
}
// 配图没到先留白，到了再淡入。断网又没存过就不显示破图，也不留空按钮。
function pictures() {
  for (const img of main.querySelectorAll('img')) {
    if (img.complete && img.naturalWidth) continue
    img.style.visibility = 'hidden'
    img.onload = () => {
      img.style.removeProperty('visibility')
      enter([img], 'scale(.92)')
    }
    img.onerror = () => {
      const button = img.closest<HTMLElement>('[data-read]')
      if (button) button.hidden = true
    }
  }
}
function fillDetail() {
  const panel = part('.detail')!
  panel.innerHTML = detail()
  pictures()
  const letters = panel.querySelector<HTMLElement>('.letters')
  if (!letters) return
  letters.onwheel = (e) => {
    if (e.deltaX || e.ctrlKey) return
    const before = letters.scrollLeft
    letters.scrollLeft += e.deltaY
    if (before !== letters.scrollLeft) e.preventDefault()
  }
  reveal(false)
  fitDetail()
}
// 选中的字在字条外时，滚到看得见的地方。
function reveal(smooth: boolean) {
  const rail = part('.letters')
  const chosen = rail?.querySelector<HTMLElement>('[aria-pressed=true]')
  if (!rail || !chosen) return
  const count = Math.max(1, Math.floor((rail.clientWidth - 28) / 64))
  rail.style.setProperty('--tile', (rail.clientWidth - count * 8) / (count + 0.5) + 'px')
  if (
    chosen.offsetLeft < rail.scrollLeft ||
    chosen.offsetLeft + chosen.offsetWidth > rail.scrollLeft + rail.clientWidth
  )
    rail.scrollTo({ left: chosen.offsetLeft, behavior: smooth && !reduced.matches ? 'smooth' : 'instant' })
}
function fitDetail() {
  if (!part('.letters')) return
  const exp = part('.exp')!
  const terms = part('.words')!
  const phone = matchMedia('(max-width:600px)').matches
  const landscape = matchMedia('(min-width:901px) and (orientation:landscape)').matches
  const hero = part('.hero')!
  const min = landscape ? 114 : phone ? 128 : hero.querySelector('img') ? 216 : 192
  exp.style.removeProperty('font-size')
  const buttons = Array.from(terms.querySelectorAll<HTMLElement>('.word'))
  buttons.forEach((b) => b.style.removeProperty('font-size'))
  for (let size = 24; size >= 16 && terms.scrollWidth > terms.clientWidth; size--)
    buttons.forEach((b) => (b.style.fontSize = size + 'px'))
  for (let size = landscape ? 27 : phone ? 21 : 31; size >= 16 && hero.clientHeight < min; size--)
    exp.style.fontSize = size + 'px'
}
const refit = () => {
  reveal(false)
  fitDetail()
}
window.addEventListener('resize', () => {
  clearGhosts()
  refit()
})
document.fonts.addEventListener('loadingdone', refit)
function wordPage(keys: string[]) {
  const matches = matchWords(words, keys)
  main.innerHTML = (matches.length ? matches : [''])
    .map((w) => {
      const spelling =
        [...words]
          .find(
            ([id, list]) =>
              list.includes(w) &&
              id
                .split(' ')
                .every((k, i) => k === keys[i] || (k.endsWith('5') && base(k) === base(keys[i]))),
          )?.[0]
          .split(' ') ?? keys
      const path = 'audio/word/' + wordKey(w, spelling.map(tone).join(' ')) + '.mp3'
      let pic: string | undefined
      const buttons = spelling
        .map((k, i) => {
          const c = w[i]
          const usable = (x: string) => syl(x)?.c.length && (!c || syl(x)!.c.includes(c))
          const same = Object.keys(dict.syllables).filter((x) => base(x) === base(k))
          const actual = usable(k) ? k : (same.find(usable) ?? (syl(k) ? k : same[0]))
          pic ??= dict.entries[c + '|' + actual]?.pic
          return `<button ${actual ? 'data-open="' + actual + '" data-letter="' + (c ?? '') + '"' : 'disabled'}><span class="py">${paint(k)}</span><span>${c ?? ''}</span></button>`
        })
        .join('')
      return `<section class="wordpage card" data-word="${w}">${pic ? '<img alt="" src="' + root + 'pics/' + pic + '.webp">' : ''}<div>${buttons}</div>${player.media.has(path.normalize()) ? '<button data-audio="' + path + '" aria-label="' + w + '">' + speaker + '</button>' : ''}</section>`
    })
    .join('')
  pictures()
  const audio = part('.wordpage [data-audio]')?.dataset.audio
  if (audio) void player.play(audio)
}
function spell() {
  main.innerHTML = manual(Object.keys(dict.syllables), selection, contour)
}
// 选了一个，其他能不能选跟着变。按钮原地更新，才看得出变的是哪些。
function update(field: string) {
  const next = document.createElement('template')
  next.innerHTML = manual(Object.keys(dict.syllables), selection, contour)
  const groups = next.content.querySelectorAll('.options')
  main.querySelectorAll('.options').forEach((group, i) => {
    group.className = groups[i].className
    const buttons = groups[i].querySelectorAll('button')
    const change = () =>
      group.querySelectorAll('button').forEach((b, j) => {
        const to = buttons[j]
        b.className = to.className
        b.disabled = to.disabled
        b.setAttribute('aria-pressed', to.ariaPressed!)
        if (b.innerHTML !== to.innerHTML) {
          b.innerHTML = to.innerHTML
          if (b.dataset.number) enter([b.querySelector('span')], 'translateY(4px)')
        }
      })
    if (group.querySelector(`[data-${field}]`)) pick(group, '.chosen', change)
    else change()
  })
}
function choose(field: keyof Selection, value: string) {
  const v = field === 'number' ? Number(value) : value
  selection = { ...selection, [field]: selection[field] === v ? undefined : v }
  const { final, number } = selection
  update(field)
  if (final && number) {
    const legal = Object.keys(dict.syllables).filter((x) => matches(split(x), selection))
    if (legal.length === 1) {
      const k = legal[0]
      select(k, undefined, base(k))
      pronounce(k)
    }
  }
}
let shown = ''
function render(still = false) {
  if (!still) {
    silence()
    if (dialog.open) dialog.close()
  }
  if (!dict) return
  const [page, c] = location.hash
    .slice(2)
    .split('/')
    .map((x) => {
      try {
        return decodeURIComponent(x)
      } catch {
        return ''
      }
    })
  const mode =
    page === 'spell' ? 'manual' : page === 'word' && c ? 'phrase' : syl(page) ? 'result' : 'home'
  still ||= !shown
  const turn = shown !== mode
  const before = seen(mic)
  clearGhosts()
  if (turn && !still) {
    leave(main, shown)
    if (shown === 'home') {
      leave($('#examples'), 'home')
      leave(hint, 'home')
    }
    if (shown === 'result') leave(compare, 'result')
  }
  const phrase = history.state?.phrase
  backWord.hidden = !phrase
  backWord.textContent = phrase?.word ?? ''
  document.body.className = shown = mode
  compare.hidden = mode !== 'result'
  if (mode !== 'result') others.replaceChildren()
  else
    for (const b of others.querySelectorAll('button')) {
      b.setAttribute('aria-pressed', String(b.dataset.open === page))
      if (b.dataset.open === page) b.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    }
  if (mode !== 'result' || !part('.board')) window.scrollTo(0, 0)
  if (mode === 'result') resultPage(page, c, still)
  else if (mode === 'manual') {
    selection = {}
    spell()
  } else if (mode === 'phrase') wordPage(c.split('-').filter((k) => /^[a-z]+[1-5]$/.test(k)))
  else main.replaceChildren()
  if (ready) say(mode === 'home' ? copy.prompt : '')
  if (still || !turn) return
  glide(mic, before, undefined, duration.flight)
  if (mode === 'home') enter([$('#examples')], 'translateY(16px)', duration.move)
  if (mode === 'result') enter([compare], 'translateX(12px)', duration.move)
  if (mode === 'manual' || mode === 'phrase')
    enter(main.children, 'translateY(16px)', duration.move, duration.exit / 3)
}
let kind = '',
  guideRow = ''
function readGuide() {
  const k = [key.at(-1), '1', '2', '3', '4']
    .map((t) => guideRow + t)
    .find((x) => player.media.has(syllablePath(x)))
  if (k) void player.play(syllablePath(k))
}
function guide(k: string, from: Element = mic) {
  const change = dialog.open
  dialog.ariaLabel = tip(k)[0]
  const options = [...new Set(rows.flatMap(contrasts))].sort(
    (a, b) => Number(['-n', 'ng'].includes(a)) - Number(['-n', 'ng'].includes(b)),
  )
  if (change && !contrasts(guideRow).includes(k)) {
    const before = contrasts(guideRow)
    guideRow = rows
      .filter((r) => contrasts(r).includes(k))
      .sort(
        (a, b) =>
          contrasts(b).filter((v) => before.includes(v)).length -
          contrasts(a).filter((v) => before.includes(v)).length,
      )[0]
  }
  readGuide()
  const picture = `<button class="diagram" data-repeat aria-label="${tip(k)[0]}">${mouth(k, change ? kind : k, true)}</button><h2>${ruby(tip(k)[1], tip(k)[2])}</h2>`
  kind = k
  if (change) {
    const face = dialog.querySelector('.face')!
    face.innerHTML = picture
    enter([face.querySelector('h2')], 'translateY(4px)')
    pick(dialog, '.chosen', () =>
      dialog
        .querySelectorAll<HTMLElement>('[data-kind]')
        .forEach((b) => {
          b.classList.toggle('chosen', b.dataset.kind === k)
          b.setAttribute('aria-pressed', String(b.dataset.kind === k))
        }),
    )
    return
  }
  dialog.innerHTML = `<button class="close" aria-label="${copy.close}" data-close>×</button><div class="face">${picture}</div>
 <div class="choices">${options.map((x) => `<button class="${x === k ? 'chosen' : ''}" aria-pressed="${x === k}" data-kind="${x}">${tip(x)[0]}</button>`).join('')}</div>`
  popup(from)
}
// 弹窗从点的地方长出来，关掉时收回去。
function popup(from: Element) {
  const r = seen(from)
  dialog.style.setProperty('--from-x', (r.x - innerWidth / 2) / 4 + 'px')
  dialog.style.setProperty('--from-y', (r.y - innerHeight / 2) / 4 + 'px')
  dialog.showModal()
}
function notice(text: string, buttons = '') {
  dialog.ariaLabel = text
  dialog.innerHTML = `<button class="close" aria-label="${copy.close}" data-close>×</button><h2>${text}</h2><div class="choices">${buttons}</div>`
  popup(mic)
}
function missed(text: string) {
  say(text)
  shake(mic)
}
function show(r: Result) {
  if ('silent' in r) {
    missed(copy.again)
    return
  }
  const { syllables, candidates } = r
  if (syllables.length > 1) {
    if (syllables.some((k) => !bases.has(base(k)))) {
      missed(copy.unclear)
      return
    }
    setHash('word/' + syllables.join('-'))
    return
  }
  const valid = candidates.filter((x) => syl(x.key))
  if (!valid.length || unclear(candidates)) {
    missed(copy.unclear)
    return
  }
  const low = uncertain(candidates) || valid[0] !== candidates[0]
  if (low && valid.length < 2) {
    missed(copy.unclear)
    return
  }
  const best = valid[0].key
  select(best, undefined, base(best))
  if (low)
    others.innerHTML = valid
      .slice(0, 4)
      .map(
        (c) =>
          `<button class="py" aria-pressed="${c.key === best}" data-open="${c.key}">${paint(c.key)}</button>`,
      )
      .join('')
  if (low) enter(others.children, 'translateX(-12px)', duration.swap, duration.exit / 3)
  pronounce(best, true)
}
function cancel() {
  active?.stop()
  active = undefined
  document.body.classList.remove('listening', 'thinking')
  mic.style.removeProperty('--level')
  if (ready) say(shown === 'home' ? copy.prompt : '')
}
async function record() {
  if (active) return active.stop()

  if (!ready) return
  say('')
  others.innerHTML = ''
  // 真正开始收音才说「我在听」，孩子跟着它开口，开头的音就不会丢。
  const recording = (active = listen({
    onOpen() {
      document.body.classList.add('listening')
      say(copy.listening)
    },
    onLevel: (x) => mic.style.setProperty('--level', String(x)),
    onThink() {
      document.body.classList.replace('listening', 'thinking')
      mic.style.removeProperty('--level')
      say('')
    },
  }))
  try {
    const r = await recording.result
    if (active !== recording) return
    cancel()
    show(r)
  } catch (e) {
    const denied =
      (e instanceof DOMException && e.name === 'NotAllowedError') ||
      (await navigator.permissions
        ?.query({ name: 'microphone' })
        .then((p) => p.state === 'denied')
        .catch(() => false))
    // 这期间可能已经去了别的页面。
    if (active !== recording) return
    cancel()
    notice(
      denied ? copy.permission : copy.error,
      `<button data-retry>${copy.retry}</button><button data-manual>${copy.spell}</button>`,
    )
  }
}
dialog.addEventListener('click', (e) => {
  if (e.target !== dialog) return
  const r = dialog.getBoundingClientRect()
  if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
    dialog.close()
})
document.addEventListener('pointerdown', (e) => {
  // 「比一比」读到一半再点是要它停，等点下去那一步再处理。
  if (!compare.contains(e.target as Node)) silence()
})
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && active) cancel()
})
document.addEventListener('click', (e) => {
  const b = (e.target as Element).closest('button')
  if (!b) return
  const halt = b === compare && b.ariaPressed === 'true'
  silence()
  if (b.hasAttribute('data-download')) {
    say(copy.preparing)
    return void init()
  }
  if (b === mic) return void record()
  cancel()
  if (!dict) return
  const d = b.dataset
  if (b === backWord) {
    const from = part('.grid span')?.getBoundingClientRect(),
      letter = char
    setHash(history.state.phrase.path)
    const home = [...main.querySelectorAll<HTMLElement>('.wordpage [data-open] span:last-child')].find(
      (x) => x.textContent === letter,
    )
    if (from && home) fly(home, from)
  }
  else if (b.id === 'home') setHash('')
  else if (b.id === 'spell' || 'manual' in d) setHash('spell')
  else if (b === compare) {
    if (halt) return
    reading(true)
    void player.play(...comparison(rows, key).map(syllablePath)).then((done) => {
      if (done) reading(false)
    })
  }
  else if ('read' in d) pronounce(key, true)
  else if ('repeat' in d) {
    readGuide()
    // 只重演这个音的动作，不再从上一个口型变过来。
    b.querySelector('svg')!.setCurrentTime(duration.move / 1000)
  }
  else if (d.guide) {
    guideRow = b.closest<HTMLElement>('.row')!.dataset.row!
    guide(d.guide, b)
  } else if (d.kind) guide(d.kind)
  else if ('close' in d) dialog.close()
  else if ('retry' in d) {
    dialog.close()
    void record()
  } else if (d.key) {
    if (d.key !== key) select(d.key, undefined, anchor, history.state?.phrase)
    pronounce(d.key)
  } else if (d.char) {
    select(key, d.char, anchor, history.state?.phrase)
  } else if (d.switch) {
    const tones = [key.at(-1), '1', '2', '3', '4'].map((n) => d.switch! + n)
    const k = tones.find((x) => syl(x)?.c.length) ?? tones.find((x) => syl(x))
    if (k) {
      select(k, undefined, anchor, history.state?.phrase)
      pronounce(k)
    }
  } else if (d.open) {
    const word = b.closest<HTMLElement>('.wordpage')?.dataset.word
    // 例子是字在前、拼音在后，词语页相反。
    const start = [...b.children].find((x) => x.textContent === d.letter)?.getBoundingClientRect()
    select(
      d.open,
      d.letter || undefined,
      base(d.open),
      word ? { path: location.hash.slice(2), word } : undefined,
    )
    const landing = part('.grid span')
    if (start && landing) fly(landing, start)
    pronounce(d.open)
    part('.chosen')?.focus({ preventScroll: true })
  } else if (d.head !== undefined) choose('head', d.head)
  else if (d.final) choose('final', d.final)
  else if (d.number) choose('number', d.number)
  else if (d.audio) void player.play(d.audio)
})
window.onpopstate = () => {
  cancel()
  render()
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    silence()
    cancel()
  }
})
// 窄屏只放得下一行声调，宽窄一换就重排这一页；正在听、正在读的都不打断。
matchMedia('(max-width:600px)').onchange = () => {
  if (shown !== 'result') return
  resultPage(key, char, true)
  player.show?.()
}
function network() {
  if (!ready) return
  if (!navigator.onLine)
    status.textContent = navigator.serviceWorker?.controller ? copy.offline : copy.disconnected
  status.classList.toggle('on', !navigator.onLine)
  // 还没显示出来就恢复了，没有淡出可等。
  if (navigator.onLine && !status.getAnimations().length) status.textContent = ''
}
window.ononline = window.onoffline = network
// 淡出以后腾出位置。
status.ontransitionend = () => {
  if (navigator.onLine) status.textContent = ''
}
async function init() {
  const timer = window.setTimeout(() => {
    if (!hint.textContent || hint.textContent === copy.prompt) say(copy.preparing)
  }, 300)
  mic.style.setProperty('--progress', '0%')
  mic.disabled = true
  try {
    if (!dict) {
      const [data, media] = await Promise.all(
        ['dict', 'audio'].map(async (name) => (await firstFetch('data/' + name + '.json')).json()),
      )
      dict = data
      player.media = new Set(media)
      bases = new Set(Object.keys(dict.syllables).map(base))
      words = wordIndex(dict)
      render()
    }
    document
      .querySelectorAll<HTMLButtonElement>('#examples button,#spell')
      .forEach((b) => (b.disabled = false))
    await load(
      (p, downloading) => {
        const percent = Math.floor(p * 100) + '%'
        mic.style.setProperty('--progress', percent)
        if (downloading) say(copy.download, percent)
        else if (hint.textContent && hint.textContent !== copy.prompt) say(copy.preparing)
      },
      { words, keys: Object.keys(dict.syllables) },
    )
    ready = true
    resume()
    mic.disabled = false
    say(shown === 'home' ? copy.prompt : '')
    network()
  } catch (e) {
    console.error(e)
    say(copy.failed)
    hint.insertAdjacentHTML('beforeend', '<button data-download>' + copy.retry + '</button>')
  } finally {
    clearTimeout(timer)
  }
}
const resume = connect(
  () => !!active || player.playing,
  () => ready,
)
void init()
document.addEventListener('contextmenu', (e) => e.preventDefault())
