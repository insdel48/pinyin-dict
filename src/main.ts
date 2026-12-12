import './style.css'
import { motion, duration } from './motion'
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
  ready = false,
  failed = false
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
       .slice(0, rows.length <= 2 ? 4 : 2)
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
  if (!entry)
    return `<button class="py solo" data-key="${key}">${paint(key)}${player.media.has(syllablePath(key)) ? speaker : ''}</button>`
  const { pic, w, e, ep } = entry
  return `<div class="letters">${syl(key)!
    .c.map((c) => `<button data-char="${c}" aria-pressed="${c === char}">${c}</button>`)
    .join('')}</div>
 <div class="hero"><div class="grid">${char}</div><div class="picture"><button class="py" data-key="${key}">${paint(key)}${player.media.has(syllablePath(key)) ? speaker : ''}</button>${pic ? `<img alt="${char}" src="${root}pics/${pic}.webp">` : ''}</div></div>
 <div class="words">${w
   .slice(0, 3)
   .map(([word, p]) => speech('audio/word/' + wordKey(word, p) + '.mp3', ruby(word, p), 'word'))
   .join('')}</div>
 ${speech('audio/exp/' + expKey(char, key) + '.mp3', ruby(e, ep), 'exp')}`
}
function setHash(path: string, origin = '') {
  history.pushState({ origin }, '', '#/' + path)
  render()
}
function select(k: string, c = syl(k)?.c[0], origin = anchor) {
  if (!syl(k)) return
  setHash(c ? k + '/' + c : k, origin)
}
function resultPage(k: string, c: string) {
  const old = key,
    prev = rows,
    was = $<HTMLElement>('.board')
  key = k
  char = syl(k)!.c.includes(c) ? c : (syl(k)!.c[0] ?? '')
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
  const panel = $('.detail'),
    scroll = $('.letters')?.scrollLeft ?? 0
  panel.classList.remove('tight')
  panel.innerHTML = detail()
  fitDetail()
  if (!panel.querySelector('.letters')) return
  const letters = $('.letters')
  if (old === k) letters.scrollLeft = scroll
  const chosen = $<HTMLButtonElement>('[aria-pressed=true]')
  if (
    chosen.offsetLeft + chosen.offsetWidth > letters.scrollLeft + letters.clientWidth ||
    chosen.offsetLeft < letters.scrollLeft
  )
    letters.scrollLeft = chosen.offsetLeft - 8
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
  const panel = $('.detail')
  if (!panel) return
  panel.classList.remove('tight')
  const explanation = panel.querySelector('.exp')
  if (
    explanation &&
    explanation.getBoundingClientRect().bottom > panel.getBoundingClientRect().bottom - 5
  )
    panel.classList.add('tight')
}
window.addEventListener('resize', fitDetail)
document.fonts.addEventListener('loadingdone', fitDetail)
function wordPage(keys: string[]) {
  const matches = matchWords(words, keys)
  main.innerHTML =
    '<section class="wordpage card">' +
    (matches.length ? matches : [''])
      .map(
        (w) =>
          `<div>${keys
            .map((k, i) => {
              const c = w[i],
                actual =
                  syl(k)?.c.length && (!c || syl(k)!.c.includes(c))
                    ? k
                    : Object.keys(dict.syllables).find(
                        (x) => base(x) === base(k) && (!c || syl(x)!.c.includes(c)),
                      )
              return `<button ${actual ? 'data-open="' + actual + '" data-letter="' + (c ?? '') + '"' : 'disabled'}><span class="py">${paint(k)}</span>${c ?? ''}</button>`
            })
            .join('')}</div>`,
      )
      .join('') +
    '</section>'
}
function spell() {
  main.innerHTML = manual(Object.keys(dict.syllables), selection, contour)
}
function choose(field: keyof Selection, value: string) {
  const v = field === 'number' ? Number(value) : value
  selection = { ...selection, [field]: selection[field] === v ? undefined : v }
  const { head, final, number } = selection
  if (head !== undefined && final && number) {
    const k = Object.keys(dict.syllables).find((x) => matches(split(x), selection))
    if (k) {
      select(k, undefined, base(k))
      pronounce(k)
      return
    }
  }
  spell()
  main.querySelector<HTMLButtonElement>(`[data-${field}="${value}"]`)?.focus({ preventScroll: true })
}
function home() {
  main.innerHTML = `<div class="welcome"><svg viewBox="0 0 340 205" aria-hidden="true" fill="none" stroke-linecap="round" stroke-linejoin="round">
 <path fill="var(--pick)" stroke="var(--line)" stroke-width="4" d="M18 50Q90 30 170 70Q250 30 322 50V182Q244 166 170 197Q96 166 18 182Z"/>
 <path fill="var(--paper)" stroke="var(--muted)" stroke-width="4" d="M170 185Q115 143 32 160V33Q103 15 170 59Q237 15 308 33V160Q225 143 170 185V59"/>
 <g stroke="var(--ink)" stroke-width="6"><path d="M58 79H90M110 94L143 74M197 85L211 96L231 70M251 67L283 90"/></g>
 <path stroke="var(--line)" stroke-width="7" d="M58 114Q100 110 141 129M198 129Q240 110 282 114"/>
 </svg><h1>${copy.prompt}</h1></div>`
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
  document.body.className = mode
  compare.hidden = mode !== 'result'
  others.innerHTML = ''
  if (mode !== 'result' || !$('.board')) window.scrollTo(0, 0)
  if (mode === 'result') resultPage(page, c)
  else if (mode === 'manual') {
    selection = {}
    spell()
  } else if (mode === 'phrase') wordPage(c.split('-').filter((k) => /^[a-z]+[1-5]$/.test(k)))
  else home()
  hint.textContent = ''
}
let kind = ''
function guide(k: string) {
  const change = dialog.open

  const options = [...new Set(rows.flatMap(contrasts))].filter((x) => tip(x))
  dialog.innerHTML = `<button class="close" aria-label="${copy.close}" data-close>×</button>
 <div class="diagram">${mouth(k, change ? kind : k, true)}</div><h2>${tip(k)[1]}</h2>
 <div class="choices">${options.map((x) => `<button class="${x === k ? 'chosen' : ''}" data-kind="${x}">${tip(x)[0]}</button>`).join('')}</div>`
  kind = k
  if (!change) dialog.showModal()
  else $('button[data-kind="' + k + '"]').focus()
}
function notice(text: string, buttons = '') {
  dialog.innerHTML = `<button class="close" aria-label="${copy.close}" data-close>×</button><h2>${text}</h2><div class="choices">${buttons}</div>`
  dialog.showModal()
}
function fly(k: string, start: DOMRect) {
  const target = $('.chosen .py')
  if (!target) return
  const end = target.getBoundingClientRect(),
    final = mic.getBoundingClientRect()
  mic.innerHTML = '<span class="py">' + paint(k) + '</span>'
  mic.classList.add('flying')
  const transform = (r: DOMRect, scale: number) =>
    'translate(' +
    (r.left + r.width / 2 - final.left - final.width / 2) +
    'px,' +
    (r.top + r.height / 2 - final.top - final.height / 2) +
    'px) scale(' +
    scale +
    ')'
  flight = motion(
    mic,
    [
      { transform: transform(start, 1.5), offset: 0 },
      { transform: transform(start, 1.5), offset: 0.28 },
      { transform: transform(end, 1), background: 'transparent', boxShadow: 'none' },
    ],
    duration.flight,
  )
  flight.onfinish = resetMic
}
function resetMic() {
  flight?.cancel()
  flight = undefined
  mic.classList.remove('flying')
  mic.innerHTML = icon
}
function show(r: Result) {
  if ('silent' in r) {
    hint.textContent = copy.again
    return
  }
  const { syllables, candidates } = r
  if (syllables.length > 1) {
    if (syllables.some((k) => !bases.has(base(k)))) {
      hint.textContent = copy.again
      return
    }
    setHash('word/' + syllables.join('-'))
    const first = r.words[0]
    const terms =
      first &&
      [...words].find(
        ([id, list]) =>
          list.includes(first) && id.split(' ').every((k, i) => base(k) === base(syllables[i])),
      )
    if (terms)
      void player.play('audio/word/' + wordKey(first, terms[0].split(' ').map(tone).join(' ')) + '.mp3')
    return
  }
  const valid = candidates.filter((x) => syl(x.key))
  if (!valid.length || unclear(candidates)) {
    hint.textContent = copy.again
    return
  }
  const low = uncertain(candidates) || valid[0] !== candidates[0]
  if (low && valid.length < 2) {
    hint.textContent = copy.again
    return
  }
  const start = mic.getBoundingClientRect(),
    best = valid[0].key
  select(best, undefined, base(best))
  if (low)
    others.innerHTML = valid
      .slice(1, 4)
      .map((c) => `<button class="py" data-open="${c.key}">${paint(c.key)}</button>`)
      .join('')
  fly(best, start)
  pronounce(best, true)
}
function cancel() {
  active?.stop()
  active = undefined
  document.body.classList.remove('listening')
  mic.style.removeProperty('--level')
  hint.textContent = ''
}
async function record() {
  if (active) return active.stop()
  if (failed) return init()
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
document.addEventListener('pointerdown', silence)
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && active) cancel()
})
document.addEventListener('click', (e) => {
  const b = (e.target as Element).closest('button')
  if (!b) return
  silence()
  resetMic()
  if (b === mic) return void record()
  cancel()
  if (!dict) return
  const d = b.dataset
  if (b.id === 'home') setHash('')
  else if (b.id === 'spell' || 'manual' in d) setHash('spell')
  else if (b === compare) void player.play(...comparison(rows, key).map(syllablePath))
  else if (d.guide) guide(d.guide)
  else if (d.kind) guide(d.kind)
  else if ('close' in d) dialog.close()
  else if ('retry' in d) {
    dialog.close()
    void record()
  } else if (d.key) {
    if (d.key !== key) select(d.key)
    pronounce(d.key)
  } else if (d.char) {
    select(key, d.char)
    $('[aria-pressed=true]').focus({ preventScroll: true })
  } else if (d.switch) {
    const tones = [key.at(-1), '1', '2', '3', '4'].map((n) => d.switch! + n)
    const k = tones.find((x) => syl(x)?.c.length) ?? tones.find((x) => syl(x))
    if (k) {
      select(k)
      pronounce(k)
    }
  } else if (d.open) {
    select(d.open, d.letter || undefined, base(d.open))
    pronounce(d.open)
    $('.chosen')?.focus({ preventScroll: true })
  } else if (d.head !== undefined) choose('head', d.head)
  else if (d.final) choose('final', d.final)
  else if (d.number) choose('number', d.number)
  else if (d.audio) void player.play(d.audio)
})
window.onpopstate = () => {
  cancel()
  resetMic()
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
  failed = false
  mic.disabled = true
  try {
    if (!dict) {
      const [data, media] = await Promise.all(
        ['dict', 'audio'].map(async (name) => (await fetch(root + 'data/' + name + '.json')).json()),
      )
      dict = data
      player.media = new Set(media)
      for (const [k, item] of Object.entries(dict.syllables)) {
        const pictured = (c: string) => Number(!!dict.entries[c + '|' + k]?.pic)
        item.c.sort((a, b) => pictured(b) - pictured(a))
      }
      bases = new Set(Object.keys(dict.syllables).map(base))
      words = wordIndex(dict)
      render()
    }
    await load(
      (p) =>
        (status.textContent =
          p >= 0.91 ? copy.preparing : copy.download + ' ' + Math.floor(p * 100) + '%'),
    )
    ready = true
    network()
  } catch (e) {
    console.error(e)
    failed = true
    status.textContent = copy.failed
  }
  mic.disabled = false
}
resetMic()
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
