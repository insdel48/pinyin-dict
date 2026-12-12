import './style.css'
import { motion, duration, moveFrom } from './motion'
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
document.title = copy.title
$('#home').append(copy.title)
$('#home').ariaLabel = copy.home
$('#spell').textContent = copy.spell
mic.ariaLabel = copy.mic
const root = import.meta.env.BASE_URL
const icon =
  '<svg viewBox="0 0 64 64" width="56%" stroke="currentColor" stroke-width="5" fill="none" stroke-linecap="round"><rect x="22" y="5" width="20" height="35" rx="10" fill="currentColor"/><path d="M13 29a19 19 0 0 0 38 0M32 48v10m-10 0h20"/></svg>'
const speaker =
  '<svg width="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 9h4l5-5v16l-5-5H3zm13-1q4 4 0 8m3-11q7 7 0 14"/></svg>'
compare.innerHTML = speaker + copy.compare
let dict: Dict,
  bases: Set<string>,
  words: Map<string, string[]>,
  key = '',
  char = '',
  anchor = '',
  rows: string[] = [],
  ready = false
let active: ReturnType<typeof listen> | undefined, flight: Animation | undefined
const syl = (k: string) => (Object.hasOwn(dict.syllables, k) ? dict.syllables[k] : undefined)
function ruby(text: string, p: string) {
  const marks = p.split(/\s+/)
  return [...text]
    .map((c, i) => (c === marks[i] ? c : `<ruby>${c}<rt>${marks[i] ?? ''}</rt></ruby>`))
    .join('')
}
function speech(path: string, content: string, cls: string) {
  return player.media.has(path.normalize())
    ? `<button class="${cls}" data-audio="${path}"><span>${content}</span>${speaker}</button>`
    : `<div class="${cls}"><span>${content}</span></div>`
}
const player = new Player(() => !!active || document.hidden)
const silence = () => player.stop()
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
    return `<div class="hero solo"><button class="grid" data-read>${char}</button><button class="py" data-key="${key}">${paint(key)}${player.media.has(syllablePath(key)) ? speaker : ''}</button></div>`
  if (!entry)
    return `<button class="py solo" data-key="${key}">${paint(key)}${player.media.has(syllablePath(key)) ? speaker : ''}</button>`
  const { pic, w, e, ep } = entry
  return `<div class="letters">${syl(key)!
    .c.map((c) => `<button data-char="${c}" aria-pressed="${c === char}">${c}</button>`)
    .join('')}</div>
 <div class="hero"><button class="grid" data-read>${char}</button><div class="picture"><button class="py" data-key="${key}">${paint(key)}${player.media.has(syllablePath(key)) ? speaker : ''}</button>${pic ? `<button data-read><img alt="${char}" src="${root}pics/${pic}.webp"></button>` : ''}</div></div>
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
function resultPage(k: string, c: string) {
  const old = key,
    prev = rows,
    was = $<HTMLElement>('.board')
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
  if (!was || prev.join() !== rows.join())
    main.innerHTML = board() + '<section class="detail card"></section>'
  else {
    document
      .querySelectorAll('.cell')
      .forEach((b) => b.classList.toggle('chosen', b.getAttribute('data-key') === key))
  }
  const panel = $('.detail')
  const strip = old === k ? panel.querySelector('.letters') : null
  const scroll = strip?.scrollLeft ?? 0
  panel.innerHTML = detail()
  const letters = panel.querySelector<HTMLElement>('.letters')
  if (!letters) return
  letters.scrollLeft = scroll
  letters.onwheel = (e) => {
    if (e.deltaX || e.ctrlKey) return
    const before = letters.scrollLeft
    letters.scrollLeft += e.deltaY
    if (before !== letters.scrollLeft) e.preventDefault()
  }
  fitDetail()
  if (was) {
    motion($('.grid'), [{ opacity: 0.4 }, { opacity: 1 }], duration.move / 2)
    const before = contrasts(base(old))
    panel.querySelectorAll('.sound').forEach((el) => {
      if (!before.includes(el.classList[1]))
        motion(el, [
          { transform: 'translateY(6px)', opacity: 0.3 },
          { transform: 'none', opacity: 1 },
        ])
    })
  }
}
function fitDetail() {
  const rail = $('.letters')
  if (!rail) return
  const count = Math.max(1, Math.floor((rail.clientWidth - 28) / 64))
  rail.style.setProperty('--tile', (rail.clientWidth - count * 8) / (count + 0.5) + 'px')
  const chosen = rail.querySelector<HTMLElement>('[aria-pressed=true]')!
  if (
    chosen.offsetLeft < rail.scrollLeft ||
    chosen.offsetLeft + chosen.offsetWidth > rail.scrollLeft + rail.clientWidth
  )
    rail.scrollLeft = chosen.offsetLeft
  const exp = $('.exp')
  const terms = $('.words')
  const phone = matchMedia('(max-width:600px)').matches
  const landscape = matchMedia('(min-width:901px) and (orientation:landscape)').matches
  const hero = $('.hero')
  const min = landscape ? 114 : phone ? 128 : hero.querySelector('img') ? 216 : 192
  exp.style.removeProperty('font-size')
  const buttons = Array.from(terms.querySelectorAll<HTMLElement>('.word'))
  buttons.forEach((b) => b.style.removeProperty('font-size'))
  for (let size = 24; size >= 16 && terms.scrollWidth > terms.clientWidth; size--)
    buttons.forEach((b) => (b.style.fontSize = size + 'px'))
  for (let size = landscape ? 27 : phone ? 21 : 31; size >= 16 && hero.clientHeight < min; size--)
    exp.style.fontSize = size + 'px'
}
window.addEventListener('resize', fitDetail)
document.fonts.addEventListener('loadingdone', fitDetail)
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
  const audio = $('.wordpage [data-audio]')?.dataset.audio
  if (audio) void player.play(audio)
}
function spell() {
  main.innerHTML = manual(Object.keys(dict.syllables), selection, contour)
}
function choose(field: keyof Selection, value: string) {
  const v = field === 'number' ? Number(value) : value
  selection = { ...selection, [field]: selection[field] === v ? undefined : v }
  const { final, number } = selection
  if (final && number) {
    const legal = Object.keys(dict.syllables).filter((x) => matches(split(x), selection))
    if (legal.length === 1) {
      const k = legal[0]
      select(k, undefined, base(k))
      pronounce(k)
      return
    }
  }
  spell()
  main.querySelector<HTMLButtonElement>(`[data-${field}="${value}"]`)?.focus({ preventScroll: true })
}
function home() {
  main.innerHTML = ''
  $('#examples').innerHTML = copy.examples
    .map(
      (pair) =>
        `<div>${pair.map(([c, k]) => `<button data-open="${k}" data-letter="${c}"><span>${c}</span><span class="py">${paint(k)}</span></button>`).join('')}</div>`,
    )
    .join('')
}
function render() {
  silence()
  if (dialog.open) dialog.close()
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
  const before = document.body.className ? mic.getBoundingClientRect() : undefined
  flight?.cancel()
  const phrase = history.state?.phrase
  backWord.hidden = !phrase
  backWord.textContent = phrase?.word ?? ''
  document.body.className = mode
  compare.hidden = mode !== 'result'
  if (mode !== 'result') others.replaceChildren()
  else
    for (const b of others.querySelectorAll('button')) {
      b.setAttribute('aria-pressed', String(b.dataset.open === page))
      if (b.dataset.open === page) b.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    }
  if (mode !== 'result' || !$('.board')) window.scrollTo(0, 0)
  if (mode === 'result') resultPage(page, c)
  else if (mode === 'manual') {
    selection = {}
    spell()
  } else if (mode === 'phrase') wordPage(c.split('-').filter((k) => /^[a-z]+[1-5]$/.test(k)))
  else home()
  if (ready) hint.textContent = mode === 'home' ? copy.prompt : ''
  if (before) flight = moveFrom(mic, before)
}
let kind = '',
  guideRow = ''
function readGuide() {
  const k = [key.at(-1), '1', '2', '3', '4']
    .map((t) => guideRow + t)
    .find((x) => player.media.has(syllablePath(x)))
  if (k) void player.play(syllablePath(k))
}
function guide(k: string) {
  const change = dialog.open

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
  dialog.innerHTML = `<button class="close" aria-label="${copy.close}" data-close>×</button>
 <button class="diagram" data-repeat aria-label="${tip(k)[0]}">${mouth(k, change ? kind : k, true)}</button><h2>${tip(k)[1]}</h2>
 <div class="choices">${options.map((x) => `<button class="${x === k ? 'chosen' : ''}" data-kind="${x}">${tip(x)[0]}</button>`).join('')}</div>`
  kind = k
  if (!change) dialog.showModal()
  else $('button[data-kind="' + k + '"]').focus()
}
function notice(text: string, buttons = '') {
  dialog.innerHTML = `<button class="close" aria-label="${copy.close}" data-close>×</button><h2>${text}</h2><div class="choices">${buttons}</div>`
  dialog.showModal()
}
mic.innerHTML = icon
function show(r: Result) {
  if ('silent' in r) {
    hint.textContent = copy.again
    return
  }
  const { syllables, candidates } = r
  if (syllables.length > 1) {
    if (syllables.some((k) => !bases.has(base(k)))) {
      hint.textContent = copy.unclear
      return
    }
    setHash('word/' + syllables.join('-'))
    return
  }
  const valid = candidates.filter((x) => syl(x.key))
  if (!valid.length || unclear(candidates)) {
    hint.textContent = copy.unclear
    return
  }
  const low = uncertain(candidates) || valid[0] !== candidates[0]
  if (low && valid.length < 2) {
    hint.textContent = copy.unclear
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
  pronounce(best, true)
}
function cancel() {
  active?.stop()
  active = undefined
  document.body.classList.remove('listening')
  mic.style.removeProperty('--level')
  if (ready) hint.textContent = document.body.classList.contains('home') ? copy.prompt : ''
}
async function record() {
  if (active) return active.stop()

  if (!ready) return
  document.body.classList.add('listening')
  hint.textContent = copy.listening
  others.innerHTML = ''
  const recording = (active = listen({ onLevel: (x) => mic.style.setProperty('--level', String(x)) }))
  try {
    const r = await recording.result
    if (active !== recording) return
    cancel()
    show(r)
  } catch (e) {
    if (active !== recording) return
    cancel()
    const denied =
      (e instanceof DOMException && e.name === 'NotAllowedError') ||
      (await navigator.permissions
        ?.query({ name: 'microphone' })
        .then((p) => p.state === 'denied')
        .catch(() => false))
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
document.addEventListener('pointerdown', silence)
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && active) cancel()
})
document.addEventListener('click', (e) => {
  const b = (e.target as Element).closest('button')
  if (!b) return
  silence()
  if (b.hasAttribute('data-download')) return void init()
  if (b === mic) return void record()
  cancel()
  if (!dict) return
  const d = b.dataset
  if (b === backWord) setHash(history.state.phrase.path)
  else if (b.id === 'home') setHash('')
  else if (b.id === 'spell' || 'manual' in d) setHash('spell')
  else if (b === compare) void player.play(...comparison(rows, key).map(syllablePath))
  else if ('read' in d) pronounce(key, true)
  else if ('repeat' in d) readGuide()
  else if (d.guide) {
    guideRow = b.closest<HTMLElement>('.row')!.dataset.row!
    guide(d.guide)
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
    $('[aria-pressed=true]').focus({ preventScroll: true })
  } else if (d.switch) {
    const tones = [key.at(-1), '1', '2', '3', '4'].map((n) => d.switch! + n)
    const k = tones.find((x) => syl(x)?.c.length) ?? tones.find((x) => syl(x))
    if (k) {
      select(k, undefined, anchor, history.state?.phrase)
      pronounce(k)
    }
  } else if (d.open) {
    const word = b.closest<HTMLElement>('.wordpage')?.dataset.word
    const start = b.lastElementChild?.getBoundingClientRect()
    select(
      d.open,
      d.letter || undefined,
      base(d.open),
      word ? { path: location.hash.slice(2), word } : undefined,
    )
    if (word && start && $('.grid')) moveFrom($('.grid'), start)
    pronounce(d.open)
    $('.chosen')?.focus({ preventScroll: true })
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
matchMedia('(max-width:600px)').onchange = () => {
  if (dict) render()
}
function network() {
  if (ready)
    status.textContent = navigator.onLine
      ? ''
      : navigator.serviceWorker?.controller
        ? copy.offline
        : copy.disconnected
}
window.ononline = window.onoffline = network
async function init() {
  hint.replaceChildren()
  const timer = window.setTimeout(() => {
    if (!hint.textContent) hint.textContent = copy.preparing
  }, 300)
  mic.style.setProperty('--progress', '0%')
  mic.disabled = true
  try {
    if (!dict) {
      const [data, media] = await Promise.all(
        ['dict', 'audio'].map(async (name) => (await fetch(root + 'data/' + name + '.json')).json()),
      )
      dict = data
      player.media = new Set(media)
      bases = new Set(Object.keys(dict.syllables).map(base))
      words = wordIndex(dict)
      render()
    }
    await load((p, downloading) => {
      const percent = Math.floor(p * 100) + '%'
      mic.style.setProperty('--progress', percent)
      if (downloading) hint.textContent = copy.download + ' ' + percent
      else if (hint.textContent) hint.textContent = copy.preparing
    })
    ready = true
    mic.disabled = false
    hint.textContent = document.body.classList.contains('home') ? copy.prompt : ''
    network()
  } catch (e) {
    console.error(e)
    hint.innerHTML = copy.failed + '<button data-download>' + copy.retry + '</button>'
  } finally {
    clearTimeout(timer)
  }
}
void init()
document.addEventListener('contextmenu', (e) => e.preventDefault())
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  const sw = navigator.serviceWorker
  let controlled = !!sw.controller
  sw.addEventListener('controllerchange', () => {
    if (controlled) location.reload()
    controlled = true
  })
  void sw.register(root + 'sw.js', { updateViaCache: 'none' }).then((reg) => {
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && navigator.onLine) void reg.update().catch(() => {})
    })
  })
}
