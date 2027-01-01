import { warmVoice } from './tts'
import { prepareWriting, writePage } from './write'
import { connect, firstFetch } from './offline'
import {
  duration,
  enter,
  fly,
  glide,
  leave,
  leaveInside,
  clearGhosts,
  pick,
  reduced,
  seen,
  shake,
} from './motion'
import { listen, load } from './asr'
import { own } from './asr/own'
import { unclear, uncertain, type Result } from './asr/decode'
import {
  base,
  tone,
  wordIndex,
  matchWords,
  wordKey,
  glossKey,
  type Dict,
  type Glossary,
} from './data/keys'
import { paint, similar, contrasts, comparison, letterSound } from './data/sounds'
import { mouth } from './mouth'
import { copy, tip } from './copy'
import { Player, syllablePath } from './playback'
import { manual, matches, split, type Selection } from './spell'
let selection: Selection = {}
const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector<T>(s)!
const main = $('main'),
  mic = $<HTMLButtonElement>('#mic'),
  hint = $('#hint'),
  status = $('#status'),
  dialog = $<HTMLDialogElement>('dialog')
const compare = document.createElement('button'),
  mine = $<HTMLButtonElement>('#mine'),
  others = $('#others')
compare.id = 'compare'
mic.ariaLabel = copy.mic
const root = import.meta.env.BASE_URL
const speaker =
  '<svg width="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 9h4l5-5v16l-5-5H3z"/><path class="wave" d="M16 8q4 4 0 8"/><path class="wave" d="M19 5q7 7 0 14"/></svg>'
mine.innerHTML = speaker + copy.mine
let dict: Dict,
  glossary: Glossary = {},
  bases: Set<string>,
  words: Map<string, string[]>,
  key = '',
  char = '',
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
  return playable(path)
    ? `<button class="${cls}" data-audio="${path}"><span>${cls === 'exp' ? content.replace(/<ruby>(?:(?!<ruby>).)*$/, '<span class="tail">$&' + speaker + '</span>') + '</span>' : content + '</span>' + speaker}</button>`
    : `<div class="${cls}"><span>${content}</span></div>`
}
const wordAudio = (word: string, p: string) => 'audio/word/' + wordKey(word, p) + '.mp3'
const explanations=new Map<string,string>()
const playable=(path:string)=>path.startsWith('tts:')||player.media.has(path.normalize())
const recorded = (paths: string[]) => paths.filter(playable).join(' ')
/** 一个词的意思：文字、注音、录音。 */
function meaning(word: string, p: string) {
  const found = glossary[glossKey(word, p)]
  return (
    found && {
      text: found[0],
      html: ruby(...found),
      audio: explanations.get(glossKey(word,p))!,
    }
  )
}
const player = new Player(() => !!active || document.hidden)
const heard = (k: string) => player.media.has(syllablePath(k))
const reading = (on: boolean) => compare.setAttribute('aria-pressed', String(on))
const silence = () => {
  player.stop()
  reading(false)
}
function pronounce(k: string, withWord = false, c = char) {
  const paths = [syllablePath(k)]
  const word = dict.entries[c + '|' + k]?.w[0]
  if (withWord && word) paths.push('audio/word/' + wordKey(...word) + '.mp3')
  void player.play(...paths)
}
const paths = ['M8 9H72', 'M8 33L72 8', 'M8 22Q28 40 38 33L72 6', 'M8 7L72 34']
const contour = (i: number) =>
  `<svg class="tone" viewBox="0 0 80 40" role="img" aria-label="${copy.tone(i + 1)}"><path id="line${i + 1}" d="${paths[i]}"/><circle r="6"/></svg>`
/** 四声：当前这个音的四个声调，点哪个听哪个。 */
function board() {
  const s = base(key)
  return `<section class="board" data-base="${s}">${paths
    .map((_, i) => {
      const k = s + (i + 1)
      return `<button class="cell ${syl(k)?.c.length ? '' : 'empty'} ${k === key ? 'chosen' : ''}" data-key="${k}" ${syl(k) ? '' : 'disabled'}>${contour(i)}<span class="py">${paint(k)}</span></button>`
    })
    .join('')}</section>`
}
/** 孩子最容易认出来的那个字：有图的优先。 */
const familiar = (k: string) => {
  const all = syl(k)?.c ?? []
  return all.slice(0, 4).find((c) => dict.entries[c + '|' + k]?.pic) ?? all[0] ?? ''
}
/** 旁边几张小卡：容易和它听混的音。 */
const near = () =>
  similar(key, bases)
    .slice(1)
    .map((s) => {
      const tones = [key.at(-1), '1', '2', '3', '4'].map((n) => s + n)
      const k = tones.find((x) => syl(x)?.c.length) ?? tones.find((x) => syl(x))!
      return `<button class="other" data-open="${k}" data-letter="${familiar(k)}"><span class="py">${paint(k)}</span><span>${familiar(k)}</span></button>`
    })
    .join('')
const label = (text: string) => (compare.innerHTML = speaker + text)
const unlike = (a: string, b: string) => contrasts(a).findIndex((k, i) => k !== contrasts(b)[i])
/** 只差一处的才拿来比，一次说清一个区别。 */
const partners = (k: string) =>
  similar(k, bases)
    .slice(1)
    .filter((s) => contrasts(s).filter((v, i) => v !== contrasts(base(k))[i]).length === 1)
// 「比一比」：整屏分成两半，读到哪边亮哪边。
function versusPage(k: string, other: string, c: string) {
  key = k
  char = syl(k)!.c.includes(c) ? c : (syl(k)!.c[0] ?? '')
  const pair = [base(k), other]
  const half = (x: string) => {
    const s = base(x),
      kind = contrasts(s)[unlike(s, pair[1 - pair.indexOf(s)])],
      c = x === key && char ? char : familiar(x),
      word = dict.entries[c + '|' + x]?.w[0]
    return `<section class="half" data-tint="${kind}" data-base="${s}"><button data-say="${x}" data-key="${x}" data-letter="${c}"><span class="py">${paint(x)}</span><span class="big">${c}</span>${word ? `<span class="name" data-audio="${wordAudio(...word)}">${ruby(...word)}</span>` : ''}</button>${kind ? `<button class="guide" data-guide="${kind}">${mouth(kind)}<span>${tip(kind)[0]}</span></button>` : ''}</section>`
  }
  const choices = partners(key)
  main.innerHTML =
    comparison(pair, key, heard).map(half).join('') +
    `<div class="again">${choices.length > 1 ? choices.map((s) => `<button class="py" data-pair="${s}" aria-pressed="${s === other}">${paint(comparison([base(key), s], key, heard)[1])}</button>`).join('') : ''}</div>`
  label(copy.listenAgain)
  part('.again')!.append(compare)
}
function detail() {
  const entry = dict.entries[char + '|' + key]
  if (!entry && char)
    return `<div class="hero solo"><button class="grid" data-read><span>${char}</span></button><button class="py" data-key="${key}"><span>${paint(key)}</span>${player.media.has(syllablePath(key)) ? speaker : ''}</button></div>`
  if (!entry)
    return `<button class="py solo" data-key="${key}"><span>${paint(key)}</span>${player.media.has(syllablePath(key)) ? speaker : ''}</button>`
  const { pic, w, e, ep } = entry
  const shownWords = brief(w),
    all = syl(key)!.c,
    more = all.length > 1 ? copy.moreChars : w.length > shownWords.length ? copy.moreWords : ''
  const readings = Object.keys(dict.syllables).filter((k) => k !== key && dict.syllables[k].c.includes(char))
  return `<div class="hero"><button class="grid" data-read><span>${char}</span></button><div class="picture">${pic ? `<button data-read><img alt="${char}" src="${root}pics/${pic}.webp"></button>` : ''}<button class="py" data-key="${key}"><span>${paint(key)}</span>${player.media.has(syllablePath(key)) ? speaker : ''}</button>${readings.length ? `<div class="readings">${readings.map((k) => `<button class="py" data-open="${k}" data-letter="${char}">${paint(k)}</button>`).join('')}</div>` : ''}</div></div>
 <div class="rail"><div class="letters">${letters(all)}</div>${more ? `<button id="more">${more}</button>` : ''}</div>
 <div class="words">${shownWords.map(([word, p]) => term(word, p)).join('')}</div>
 <div class="exps">${speech(explanations.get(char+'|'+key)!, ruby(e, ep), 'exp')}${shownWords
   .map(([word, p]) => {
     const m = meaning(word, p)
     return m ? speech(m.audio, m.html, 'exp').replace('class="exp"', 'class="exp" inert') : ''
   })
   .join('')}</div>`
}
// 字页一行放三个词，拼音太长就放两个，其余在「更多字」里。
const brief = (w: [string, string][]) =>
  w.slice(0, w.slice(0, 3).reduce((n, [, p]) => n + p.length, 0) > 40 ? 2 : 3)
const letters = (all: string[]) =>
  all.map((c) => `<button data-char="${c}" aria-pressed="${c === char}">${c}</button>`).join('')
// 点一个词，下面换成这个词的意思。
function term(word: string, p: string) {
  const m = meaning(word, p),
    audio = recorded([wordAudio(word, p), m?.audio ?? ''])
  return m || audio
    ? `<button class="word" ${m ? 'data-term aria-pressed="false"' : ''} ${audio ? `data-audio="${audio}"` : ''}><span>${ruby(word, p)}</span>${audio ? speaker : ''}</button>`
    : `<div class="word"><span>${ruby(word, p)}</span></div>`
}
function explain(b: HTMLElement | null) {
  const chosen = part('.words [aria-pressed=true]')
  const terms = [...main.querySelectorAll('.words [data-term]')],
    exps = [...main.querySelectorAll<HTMLElement>('.exps .exp')]
  if (!terms.length || b === chosen) return
  const next = exps[b ? terms.indexOf(b) + 1 : 0]
  pick(part('.words')!, '[aria-pressed=true]', () =>
    terms.forEach((t) => t.setAttribute('aria-pressed', String(t === b))),
  )
  for (const x of exps) x.inert = x !== next
  enter([next], 'translateY(4px)')
}
// 「更多字」：左边是这个音的全部字，右边是选中那个字的意思和它的词。
const story = () => {
  const entry = dict.entries[char + '|' + key]
  if (!entry) return ''
  const { w, e, ep, pic } = entry
  return `<div class="about"><button class="grid" data-read><span>${char}</span></button>${speech(explanations.get(char+'|'+key)!, ruby(e, ep), 'exp')}${pic ? `<button class="photo" data-read><img alt="${char}" src="${root}pics/${pic}.webp"></button>` : ''}</div>
 <div class="terms">${w
   .map(([word, p]) => {
     const m = meaning(word, p),
       audio = recorded([wordAudio(word, p), m?.audio ?? '']),
       tag = audio ? 'button' : 'div'
     return `<${tag} class="term" ${audio ? `data-audio="${audio}"` : ''}><span class="name">${ruby(word, p)}${audio ? speaker : ''}</span><span class="mean">${m?.html ?? ''}</span></${tag}>`
   })
   .join('')}</div>`
}
function morePage(k: string, c: string, still: boolean) {
  const old = key,
    from = part('.shelf [data-char][aria-pressed=true]')
  key = k
  char = syl(k)!.c.includes(c) ? c : (syl(k)!.c[0] ?? '')
  const shelf = part('.shelf')
  const chars = () => (syl(k)!.c.length ? letters(syl(k)!.c) : '')
  if (!shelf) {
    main.innerHTML = `<section class="shelf card"><div class="tabs">${[1, 2, 3, 4]
      .map((n) => {
        const t = base(k) + n
        return `<button class="cell ${t === k ? 'chosen' : ''}" data-key="${t}" ${syl(t)?.c.length ? '' : 'disabled'}><span class="py">${paint(t)}</span></button>`
      })
      .join(
        '',
      )}</div><div class="chars">${chars()}</div></section><section class="story card">${story()}</section>`
    pictures()
    part('.chars [aria-pressed=true]')?.scrollIntoView({ block: 'nearest' })
    return
  }
  const panel = part('.story')!,
    list = part('.chars')!
  if (!still) leaveInside(panel, '.terms')
  if (old === k)
    pick(list, '[aria-pressed=true]', () =>
      list
        .querySelectorAll<HTMLElement>('button')
        .forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.char === char))),
    )
  else {
    pick(shelf, '.chosen', () =>
      shelf
        .querySelectorAll<HTMLElement>('.cell')
        .forEach((b) => b.classList.toggle('chosen', b.dataset.key === k)),
    )
    list.innerHTML = chars()
    list.scrollTop = 0
    if (!still) enter([list], 'translateY(12px)')
  }
  panel.innerHTML = story()
  panel.scrollTop = 0
  pictures()
  if (still) return
  const way = old === k ? toward(from, part('.chars [aria-pressed=true]')) : 'translateY(12px)'
  enter(panel.querySelectorAll('.grid span,.exp,.photo,.terms'), way)
}
type Phrase = { path: string; word: string }
// 「更多字」的返回：退回进来的那一页，换成现在选中的字，字飞回田字格。
let homeward: (() => void) | undefined
function goHome() {
  if (homeward) return
  const from = part('.grid span')?.getBoundingClientRect(),
    path = '#/' + key + '/' + char
  const land = () => {
    homeward = undefined
    history.replaceState({ ...history.state, inner: false }, '', path)
    render()
    const landing = part('.grid span')
    if (from && landing) fly(landing, from)
  }
  if (!history.state?.inner) return land()
  homeward = land
  history.back()
}
const back = $('#back')
function setHash(path: string, phrase?: Phrase, inner = false) {
  const writing = (shown === 'write' || !!history.state?.writing) && !!syl(path.split('/')[0])
  if (writing && shown === 'result') history.replaceState({ writing }, '', '#/' + path)
  else history.pushState({ phrase, inner, writing, fresh: path === 'write' }, '', '#/' + path)
  render()
}
function select(k: string, c = syl(k)?.c[0], phrase?: Phrase) {
  if (syl(k)) setHash(c ? k + '/' + c : k, phrase)
}
// 在「更多字」里挑来挑去不算新的一页，按返回直接回到原来的画面。
function browse(k: string, c = syl(k)?.c[0]) {
  history.replaceState(history.state, '', '#/more/' + k + '/' + (c ?? ''))
  render()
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
    was = part('.board')
  key = k
  const phrase = history.state?.phrase as Phrase | undefined
  char =
    syl(k)!.c.includes(c) || (phrase?.word.includes(c) && /^\p{Script=Han}$/u.test(c))
      ? c
      : (syl(k)!.c[0] ?? '')
  const fresh = was?.dataset.base !== base(k)
  if (fresh) {
    if (was && !still) leave(main, 'result')
    main.innerHTML = '<section class="detail"></section><div class="near">' + near() + '</div>' + board()
    label(partners(key).length ? copy.compare : copy.tones)
    part('.near')!.append(compare)
    fillDetail()
    if (!still)
      enter(
        [part('.detail'), part('.near'), part('.board')],
        'translateY(16px)',
        duration.move,
        duration.exit / 3,
      )
    return
  }
  const panel = part('.detail')!
  const strip = panel.querySelector('.letters')
  const chosen = () => (old === k ? strip?.querySelector('[aria-pressed=true]') : part('.chosen')) ?? null
  if (old === k && (oldChar === char || !strip || !dict.entries[char + '|' + k])) {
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
    pick(strip!, '[aria-pressed=true]', () =>
      strip!
        .querySelectorAll('button')
        .forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.char === char))),
    )
    const next = document.createElement('template')
    next.innerHTML = detail()
    for (const part of ['.hero', '.words', '.exps'])
      panel.querySelector(part)!.replaceWith(next.content.querySelector(part)!)
    pictures()
    reveal(true)
    fitDetail()
  } else {
    pick(main, '.chosen', () =>
      main
        .querySelectorAll('.cell')
        .forEach((b) => b.classList.toggle('chosen', b.getAttribute('data-key') === key)),
    )
    part('.near')!.innerHTML = near()
    part('.near')!.append(compare)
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
      old === k ? null : panel.querySelector('.rail'),
      panel.querySelector('.grid span'),
      old === k ? panel.querySelector('.picture [data-read]') : panel.querySelector('.picture'),
      panel.querySelector('.words'),
      panel.querySelector('.exps'),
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
      else img.hidden = true
    }
  }
}
function fillDetail() {
  const panel = part('.detail')!
  panel.innerHTML = detail()
  pictures()
  const letters = panel.querySelector<HTMLElement>('.letters')
  if (!letters) return
  letters.onscroll = () => fadeEdge(letters)
  letters.onwheel = (e) => {
    if (e.deltaX || e.ctrlKey) return
    const before = letters.scrollLeft
    letters.scrollLeft += e.deltaY
    if (before !== letters.scrollLeft) e.preventDefault()
  }
  reveal(false)
  fitDetail()
}
function fadeEdge(el: HTMLElement) {
  const remaining = el.matches('.letters')
    ? el.scrollWidth - el.clientWidth - el.scrollLeft
    : el.scrollHeight - el.clientHeight - el.scrollTop
  el.classList.toggle('has-more', remaining > 1)
}
// 选中的字在字条外时，滚到看得见的地方。
function reveal(smooth: boolean) {
  const rail = part('.letters')
  const chosen = rail?.querySelector<HTMLElement>('[aria-pressed=true]')
  if (!rail || !chosen) return
  const count = Math.max(1, Math.floor((rail.clientWidth - 28) / 66))
  rail.style.setProperty('--tile', (rail.clientWidth - count * 10) / (count + 0.5) + 'px')
  if (
    chosen.offsetLeft < rail.scrollLeft ||
    chosen.offsetLeft + chosen.offsetWidth > rail.scrollLeft + rail.clientWidth
  )
    rail.scrollTo({ left: chosen.offsetLeft, behavior: smooth && !reduced.matches ? 'smooth' : 'instant' })
  fadeEdge(rail)
}
function fitDetail() {
  if (!part('.letters')) return
  const exps = part('.exps')!,
    terms = part('.words')!
  const large = innerWidth > 600
  exps.style.removeProperty('font-size')
  const buttons = Array.from(terms.querySelectorAll<HTMLElement>('.word'))
  buttons.forEach((b) => b.style.removeProperty('font-size'))
  const last = buttons.at(-1)
  const tooWide = () => last && last.getBoundingClientRect().right > terms.getBoundingClientRect().right
  for (let size = large ? 32 : 24; size >= 16 && tooWide(); size--)
    buttons.forEach((b) => (b.style.fontSize = size + 'px'))
  for (let size = large ? 31 : 22; size >= 18 && exps.scrollHeight > exps.clientHeight; size--)
    exps.style.fontSize = size + 'px'
}
const refit = () => {
  main.querySelectorAll<HTMLElement>('.options > div').forEach(fadeEdge)
  reveal(false)
  fitDetail()
}
window.addEventListener('resize', () => {
  clearGhosts()
  refit()
})
document.fonts.addEventListener('loadingdone', refit)
const spoken = (path: string) => path.split('-').filter((k) => /^[a-z]+[1-5]$/.test(k))
function wordPage(keys: string[], quiet = false) {
  const matches = matchWords(words, keys)
  const none = matches.length ? '' : `<p class="none">${copy.noWord}</p>`
  main.innerHTML = (matches.length ? matches : [''])
    .map((w) => {
      const spelling =
        [...words]
          .find(
            ([id, list]) =>
              list.includes(w) &&
              id.split(' ').every((k, i) => k === keys[i] || (k.endsWith('5') && base(k) === base(keys[i]))),
          )?.[0]
          .split(' ') ?? keys
      const p = spelling.map(tone).join(' '),
        path = wordAudio(w, p),
        m = meaning(w, p)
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
      return `<section class="wordpage card" data-word="${w}">${pic ? '<img alt="" src="' + root + 'pics/' + pic + '.webp">' : ''}<div>${buttons}</div>${player.media.has(path.normalize()) ? '<button data-audio="' + path + '" aria-label="' + w + '">' + speaker + '</button>' : ''}${m ? speech(m.audio, m.html, 'exp') : ''}</section>`
    })
    .join('')
  part('.wordpage')!.insertAdjacentHTML('beforeend', none)
  pictures()
  if (quiet) return
  const audio = part('.wordpage [data-audio]')?.dataset.audio
  if (audio) void player.play(audio)
  else if (none) void player.play(...keys.map(syllablePath))
}
function spell() {
  main.innerHTML = manual(Object.keys(dict.syllables), selection, contour)
  for (const group of main.querySelectorAll<HTMLElement>('.options > div')) {
    group.onscroll = () => fadeEdge(group)
    fadeEdge(group)
  }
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
  const { head, final, number } = selection
  update(field)
  const sounds = {
    head: head && letterSound('head', head, heard),
    final: final && letterSound('final', final, heard),
    number: number && letterSound('final', final || 'a', heard, number),
  }
  if (final && number) {
    const legal = Object.keys(dict.syllables).filter((x) => matches(split(x), selection))
    if (legal.length === 1) {
      const k = legal[0]
      select(k)
      // 声母、韵母、整个音连着读，听得出是怎么拼起来的。没有声母的，只读整个音。
      const parts = sounds.head && sounds.final ? [sounds.head, sounds.final] : []
      void player.play(...[...parts, k].map(syllablePath))
      return
    }
  }
  if (sounds[field]) void player.play(syllablePath(sounds[field]))
}
let shown = ''
// 词语的意思随后到，到了只补进眼前的内容：滚到哪、选中哪个、是不是在听都不动。没取到，下次换页或联网再取。
let fetching = false
async function loadGlossary() {
  if (fetching) return
  fetching = true
  try {
    glossary = await (await firstFetch('data/words.json')).json()
    for(const id of Object.keys(glossary)) explanations.set(id, 'tts:'+explanations.size)
  } catch (e) {
    console.error(e)
    fetching = false
    return
  }
  const items = () => [...main.querySelectorAll<HTMLElement>('.word,.term,button:not(.exp)')],
    panels = () => [...main.querySelectorAll('.letters,.story')]
  const at = items().indexOf(document.activeElement as HTMLElement),
    rolled = panels().map((x) => [x.scrollLeft, x.scrollTop]),
    top = scrollY
  if (shown === 'result') fillDetail()
  else if (shown === 'more') {
    part('.story')!.innerHTML = story()
    pictures()
  } else if (shown === 'phrase') wordPage(spoken(location.hash.split('/')[2]), true)
  else return
  panels().forEach((x, i) => x.scrollTo(rolled[i][0], rolled[i][1]))
  window.scrollTo(0, top)
  if (at >= 0) items()[at]?.focus({ preventScroll: true })
  player.show?.()
}
function render(still = false) {
  if (!still) {
    silence()
    if (dialog.open) dialog.close()
  }
  if (!dict) return
  if (!still) void loadGlossary()
  const [page, c, d, e] = location.hash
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
    page === 'write'
      ? 'write'
      : page === 'word' && c
        ? 'phrase'
        : page === 'more' && syl(c)
          ? 'more'
          : page === 'vs' && syl(c) && partners(c).includes(d)
            ? 'versus'
            : syl(page)
              ? 'result'
              : 'home'
  const quiet = still
  still ||= !shown
  const turn = shown !== mode
  const before = seen(mic)
  clearGhosts()
  if (turn && !still) leave(main, shown)
  const phrase = history.state?.phrase
  back.hidden = !history.state?.writing && !phrase && mode !== 'more' && mode !== 'versus'
  if (history.state?.writing) back.ariaLabel = copy.write
  else back.removeAttribute('aria-label')
  back.classList.toggle('py', mode === 'more')
  if (mode === 'more') back.innerHTML = paint(c)
  else back.textContent = mode === 'versus' ? copy.done : (phrase?.word ?? '')
  document.body.className = shown = mode
  $('#home').hidden = mode === 'home' || mode === 'versus'
  if (mode === 'home') forgetVoice()
  mine.hidden = mode !== 'result' || !mine.dataset.audio
  if (mode !== 'result') others.replaceChildren()
  else
    for (const b of others.querySelectorAll('button')) {
      b.setAttribute('aria-pressed', String(b.dataset.open === page))
      if (b.dataset.open === page) b.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    }
  if (!(mode === 'result' && part('.board')) && !(mode === 'more' && part('.shelf'))) window.scrollTo(0, 0)
  if (mode === 'write') {
    writePage(main, history.state?.fresh)
    if (history.state?.fresh) history.replaceState({}, '')
    void prepareWriting()
  } else if (mode === 'result') resultPage(page, c, still)
  else if (mode === 'more') morePage(c, d, still)
  else if (mode === 'versus') versusPage(c, d, e)
  else if (mode === 'phrase') wordPage(spoken(c), quiet)
  else if (turn || !quiet) {
    selection = {}
    spell()
  }
  if (ready) say(mode === 'home' ? copy.prompt : '')
  if (still || !turn) return
  glide(mic, before, undefined, duration.flight)
  if (mode !== 'result') enter(main.children, 'translateY(16px)', duration.move, duration.exit / 3)
}
let kind = '',
  guideBase = ''
function readGuide() {
  const k = [key.at(-1), '1', '2', '3', '4']
    .map((t) => guideBase + t)
    .find((x) => player.media.has(syllablePath(x)))
  if (k) void player.play(syllablePath(k))
}
function guide(k: string, from: Element = mic) {
  const change = dialog.open
  dialog.ariaLabel = tip(k)[0]
  const options = [...new Set(similar(key, bases).flatMap(contrasts))].sort(
    (a, b) => Number(['-n', 'ng'].includes(a)) - Number(['-n', 'ng'].includes(b)),
  )
  if (change && !contrasts(guideBase).includes(k)) {
    const before = contrasts(guideBase)
    guideBase = similar(key, bases)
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
      dialog.querySelectorAll<HTMLElement>('[data-kind]').forEach((b) => {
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
function show(r: Result, chunks: Parameters<typeof own>[0]) {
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
  const choices = low ? valid.filter((x) => familiar(x.key)) : valid
  if (low && choices.length < 2) {
    missed(copy.unclear)
    return
  }
  mine.dataset.audio = URL.createObjectURL(own(chunks))
  const best = choices[0].key
  select(best, low ? familiar(best) : undefined)
  if (low)
    others.innerHTML = choices
      .slice(0, 4)
      .map(
        (c) =>
          `<button aria-pressed="${c.key === best}" data-open="${c.key}" data-letter="${familiar(c.key)}"><span>${familiar(c.key)}</span><span class="py">${paint(c.key)}</span></button>`,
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
function forgetVoice() {
  if (mine.dataset.audio) URL.revokeObjectURL(mine.dataset.audio)
  delete mine.dataset.audio
  mine.hidden = true
}
async function record() {
  if (active) return active.stop()

  if (!ready) return
  say('')
  forgetVoice()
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
    show(r, recording.chunks)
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
    notice(denied ? copy.permission : copy.error, `<button data-retry>${copy.retry}</button>`)
  }
}
dialog.addEventListener('click', (e) => {
  if (e.target !== dialog) return
  const r = dialog.getBoundingClientRect()
  if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) dialog.close()
})
document.addEventListener('pointerdown', (e) => {
  // 「比一比」读到一半再点是要它停，等点下去那一步再处理。
  if (!compare.contains(e.target as Node)) silence()
})
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && active) cancel()
})
document.addEventListener('click', (e) => {
  const at = e.target as Element
  // 首页那一整条都能点，不只是小话筒。
  const b = at.closest('button') ?? (shown === 'home' && at.closest('#speak') ? mic : null)
  if (!b || b.disabled) return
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
  if (b === back && (shown === 'more' || shown === 'versus')) {
    goHome()
  } else if (b.id === 'more') {
    const from = part('.grid span')?.getBoundingClientRect()
    setHash('more/' + key + '/' + char, history.state?.phrase, true)
    const landing = part('.grid span')
    if (from && landing) fly(landing, from)
  } else if (b.id === 'write') setHash('write')
  else if (b === back && history.state?.writing) history.back()
  else if (b === back) {
    const from = part('.grid span')?.getBoundingClientRect(),
      letter = char
    setHash(history.state.phrase.path)
    const home = [...main.querySelectorAll<HTMLElement>('.wordpage [data-open] span:last-child')].find(
      (x) => x.textContent === letter,
    )
    if (from && home) fly(home, from)
  } else if (b.id === 'home') setHash('')
  else if (b === mine) void player.play(d.audio!, syllablePath(key))
  else if (d.pair) {
    history.replaceState(history.state, '', '#/vs/' + key + '/' + d.pair + '/' + char)
    render()
    compare.click()
  } else if ('say' in d) pronounce(d.say!, true, d.letter)
  else if (b === compare) {
    if (halt) return
    if (shown === 'result' && partners(key).length)
      setHash('vs/' + key + '/' + partners(key)[0] + '/' + char, history.state?.phrase, true)
    reading(true)
    const sounds =
      shown === 'versus'
        ? [...main.querySelectorAll<HTMLElement>('[data-say]')].map((b) => b.dataset.say!)
        : comparison([base(key)], key, heard)
    void player.play(...sounds.map(syllablePath)).then((done) => {
      if (done) reading(false)
    })
  } else if ('read' in d) {
    explain(null)
    pronounce(key, true)
  } else if ('repeat' in d) {
    readGuide()
    // 只重演这个音的动作，不再从上一个口型变过来。
    b.querySelector('svg')!.setCurrentTime(duration.move / 1000)
  } else if (d.guide) {
    guideBase = b.closest<HTMLElement>('.half')!.dataset.base!
    guide(d.guide, b)
  } else if (d.kind) guide(d.kind)
  else if ('close' in d) dialog.close()
  else if ('retry' in d) {
    dialog.close()
    void record()
  } else if (d.key && shown === 'more') {
    if (d.key !== key) browse(d.key)
    pronounce(d.key)
  } else if (d.char && shown === 'more') {
    browse(key, d.char)
    pronounce(key, true)
  } else if (d.key) {
    if (d.key !== key) select(d.key, undefined, history.state?.phrase)
    pronounce(d.key)
  } else if (d.char) {
    select(key, d.char, history.state?.phrase)
    pronounce(key, true)
  } else if (d.open) {
    const word = b.closest<HTMLElement>('.wordpage')?.dataset.word
    // 候选是字在前、拼音在后，词语页相反。
    const start = [...b.children].find((x) => x.textContent === d.letter)?.getBoundingClientRect()
    select(d.open, d.letter || undefined, word ? { path: location.hash.slice(2), word } : undefined)
    const landing = part('.grid span')
    if (start && landing) fly(landing, start)
    pronounce(d.open, !!d.letter)
    part('.chosen')?.focus({ preventScroll: true })
  } else if (d.head !== undefined) choose('head', d.head)
  else if (d.final) choose('final', d.final)
  else if (d.number) choose('number', d.number)
  else if ('term' in d && b.ariaPressed === 'true') explain(null)
  else if (d.audio || 'term' in d) {
    // 这个词还没有意思时，也不留着上一个词的。
    if (b.matches('.word')) explain('term' in d ? b : null)
    if (d.audio) void player.play(...d.audio.split(' '))
  }
})
window.onpopstate = () => {
  cancel()
  if (homeward) homeward()
  else render()
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    silence()
    cancel()
  }
})
function network() {
  if (!ready) return
  if (!navigator.onLine)
    status.textContent = navigator.serviceWorker?.controller ? copy.offline : copy.disconnected
  status.classList.toggle('on', !navigator.onLine)
  // 还没显示出来就恢复了，没有淡出可等。
  if (navigator.onLine && !status.getAnimations().length) status.textContent = ''
}
window.onoffline = network
window.ononline = () => {
  network()
  if (dict) {
    void loadGlossary()
    void prepareWriting()
  }
}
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
      for(const id of Object.keys(dict.entries)) explanations.set(id, "tts:"+explanations.size)
      player.media = new Set(media)
      bases = new Set(Object.keys(dict.syllables).map(base))
      words = wordIndex(dict)
      render()
      // 程序和字典还没到就点了的，index.html 里先记下，到了再点。
      $('[data-early]')?.click()
      requestAnimationFrame(() => requestAnimationFrame(() => void prepareWriting()))
    }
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
    if(dict) warmVoice()
    clearTimeout(timer)
  }
}
const resume = connect(
  () => !!active || player.playing,
  () => ready,
)
void init()
document.addEventListener('contextmenu', (e) => e.preventDefault())
