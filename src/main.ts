import './style.css'
import { motion, duration, reduced } from './motion'
import { listen, load } from './asr'
import { uncertain, type Result } from './asr/decode'
import { base, initial, tone, wordIndex, matchWords, wordKey, expKey, type Dict } from './data/keys'
import { paint, similar, contrasts } from './data/sounds'
import { mouth, tip } from './mouth'
declare const __MEDIA__: string[]
const media = new Set(__MEDIA__)
const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector<T>(s)!
const main = $('main'),
  mic = $<HTMLButtonElement>('#mic'),
  hint = $('#hint'),
  status = $('#status'),
  dialog = $<HTMLDialogElement>('dialog')
const root = import.meta.env.BASE_URL
const icon =
  '<svg viewBox="0 0 64 64" width="56%" stroke="currentColor" stroke-width="5" fill="none" stroke-linecap="round"><rect x="22" y="5" width="20" height="35" rx="10" fill="currentColor"/><path d="M13 29a19 19 0 0 0 38 0M32 48v10m-10 0h20"/></svg>'
const speaker =
  '<svg width="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 9h4l5-5v16l-5-5H3zm13-1q4 4 0 8m3-11q7 7 0 14"/></svg>'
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
  return media.has(path)
    ? `<button class="${cls}" data-audio="${path}">${content}${speaker}</button>`
    : `<div class="${cls}">${content}</div>`
}
let audio: HTMLAudioElement | undefined,
  frame = 0
function silence() {
  audio?.pause()
  audio = undefined
  cancelAnimationFrame(frame)
  document.querySelectorAll('.playing').forEach((x) => x.classList.remove('playing'))
}
function play(path: string, n?: string) {
  silence()
  const a = (audio = new Audio(root + path))
  const line = n ? document.querySelector<SVGPathElement>('#line' + n) : null
  if (line) {
    const dot = line.nextElementSibling!,
      length = line.getTotalLength()
    const tick = () => {
      if (audio !== a) return
      const p = line.getPointAtLength(length * (a.currentTime / a.duration || 0))
      dot.setAttribute('cx', String(p.x))
      dot.setAttribute('cy', String(p.y))
      dot.classList.add('playing')
      if (!reduced.matches) frame = requestAnimationFrame(tick)
    }
    a.onplaying = tick
  }
  a.onended = () => {
    if (a === audio) silence()
  }
  a.play().catch(() => {
    if (audio === a) silence()
  })
}
function pronounce(k: string) {
  if (syl(k)) play('audio/syl/' + k + '.mp3', k.at(-1))
}
const paths = ['M8 9H72', 'M8 33L72 8', 'M8 22Q28 40 38 33L72 6', 'M8 7L72 34']
const contour = (i: number) =>
  `<svg class="tone" viewBox="0 0 80 40" role="img" aria-label="${i + 1}声"><path id="line${i + 1}" d="${paths[i]}"/><circle r="6"/></svg>`
function row(s: string) {
  const kinds = contrasts(s)
  return `<div class="row" data-row="${s}">
 ${kinds.length ? `<button class="guide" data-guide="${s}">${mouth(kinds[0])}<span>${kinds.map((k) => tip(k)[0]).join(' · ')}</span></button>` : '<div></div>'}
 ${paths
   .map((_, i) => {
     const k = s + (i + 1),
       c = syl(k)?.c ?? []
     return `<button class="cell ${!c.length ? 'empty' : ''} ${k === key ? 'chosen' : ''}" data-key="${k}" ${syl(k) ? '' : 'disabled'}><span class="py" data-size="${s.length}">${paint(k)}</span><span>${c.slice(0, 2).join('')}</span></button>`
   })
   .join('')}</div>`
}
function board() {
  return `<section class="board card"><div class="tones"><span></span>${paths.map((_, i) => contour(i)).join('')}</div>
 ${rows.map(row).join('')}
 <div class="alternatives">${rows
   .slice(1)
   .map((s) => `<button class="py" data-switch="${s}">${paint(s)}</button>`)
   .join('')}</div></section>`
}
function detail() {
  const entry = dict.entries[char + '|' + key]
  if (!entry) return `<button class="py solo" data-key="${key}">${paint(key)}${speaker}</button>`
  const { pic, w, e, ep } = entry
  return `<div class="letters">${syl(key)!
    .c.map((c) => `<button data-char="${c}" aria-pressed="${c === char}">${c}</button>`)
    .join('')}</div>
 <div class="hero"><div class="grid">${char}</div><div class="picture"><button class="py" data-key="${key}">${paint(key)}${speaker}</button>${pic ? `<img alt="${char}" src="${root}pics/${pic}.webp">` : ''}</div></div>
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
  panel.innerHTML = detail()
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
function spell(h?: string, s?: string) {
  const heads = [...'bpmfdtnlgkhjqx', 'zh', 'ch', 'sh', ...'rzcsyw', ''].filter((x) =>
    [...bases].some((s) => initial(s) === x),
  )
  main.innerHTML = `<section class="manual card">
 <div class="options">${heads.map((x) => `<button data-head="${x}" class="py ${x === h ? 'chosen' : ''}">${x || '无声母'}</button>`).join('')}</div>
 ${
   h !== undefined
     ? `<div class="options">${[...bases]
         .filter((x) => initial(x) === h)
         .map(
           (x) =>
             `<button class="py ${s === x ? 'chosen' : ''}" data-final="${x}">${tone(x.slice(h.length).replace(/^[u]/, ['j', 'q', 'x', 'y'].includes(h) ? 'v' : 'u'))}</button>`,
         )
         .join('')}</div>`
     : ''
 }
 ${
   s
     ? `<div class="options">${paths
         .map((_, i) => s + (i + 1))
         .filter((k) => syl(k))
         .map(
           (k) =>
             `<button class="py" data-open="${k}">${contour(Number(k.at(-1)) - 1)}${paint(k)}</button>`,
         )
         .join('')}</div>`
     : ''
 }</section>`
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
  if (mode !== 'result' || !$('.board')) window.scrollTo(0, 0)
  if (mode === 'result') resultPage(page, c)
  else if (mode === 'manual') spell()
  else if (mode === 'phrase') wordPage(c.split('-').filter((k) => /^[a-z]+[1-5]$/.test(k)))
  else main.innerHTML = ''
  hint.textContent = mode === 'home' ? '点一下，读拼音' : ''
}
let kind = ''
function guide(k: string) {
  const change = dialog.open

  const options = [...new Set(rows.flatMap(contrasts))].filter((x) => tip(x))
  dialog.innerHTML = `<button class="close" aria-label="关闭" data-close>×</button>
 <div class="diagram">${mouth(k, change ? kind : k, true)}</div><h2>${tip(k)[1]}</h2>
 <div class="choices">${options.map((x) => `<button class="${x === k ? 'chosen' : ''}" data-kind="${x}">${tip(x)[0]}</button>`).join('')}</div>`
  kind = k
  if (!change) dialog.showModal()
  else $('button[data-kind="' + k + '"]').focus()
}
function notice(text: string, buttons = '') {
  dialog.innerHTML = `<button class="close" aria-label="关闭" data-close>×</button><h2>${text}</h2><div class="choices">${buttons}</div>`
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
    hint.textContent = '再读一次'
    return
  }
  const { syllables, candidates } = r
  if (syllables.length > 1) return setHash('word/' + syllables.join('-'))
  const valid = candidates.filter((x) => syl(x.key))
  if (!valid.length) {
    hint.textContent = '再读一次'
    return
  }
  if (uncertain(candidates) || valid[0] !== candidates[0]) {
    notice(
      '你读的是哪个音？',
      valid
        .slice(0, 4)
        .map((x) => `<button class="py" data-open="${x.key}">${paint(x.key)}</button>`)
        .join(''),
    )
    return
  }
  const start = mic.getBoundingClientRect()
  select(syllables[0], undefined, base(syllables[0]))
  fly(syllables[0], start)
}
function cancel() {
  active?.stop()
  active = undefined
  document.body.classList.remove('listening')
  mic.style.removeProperty('--level')
  hint.textContent = document.body.classList.contains('home') ? '点一下，读拼音' : ''
}
async function record() {
  if (active) return active.stop()
  if (failed) return init()
  if (!ready) return
  document.body.classList.add('listening')
  hint.textContent = '我在听'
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
      denied ? '请在网站设置里允许使用麦克风' : '麦克风没打开，再试一次',
      '<button data-retry>再试一次</button><button data-manual>自己拼</button>',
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
  else if (d.guide) guide(contrasts(d.guide)[0])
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
  } else if ('head' in d) {
    spell(d.head)
    $('.options:nth-child(2) button')?.focus()
  } else if (d.final) {
    spell(initial(d.final), d.final)
    $('.options:nth-child(3) button')?.focus()
  } else if (d.audio) play(d.audio)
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
        ? '离线可用'
        : '已断网'
}
window.ononline = window.onoffline = network
async function init() {
  failed = false
  mic.disabled = true
  try {
    if (!dict) {
      dict = await (await fetch(root + 'data/dict.json')).json()
      bases = new Set(Object.keys(dict.syllables).map(base))
      words = wordIndex(dict)
      render()
    }
    await load(
      (p) => (status.textContent = p >= 0.91 ? '正在准备…' : '下载语音包 ' + Math.floor(p * 100) + '%'),
    )
    ready = true
    network()
  } catch (e) {
    console.error(e)
    failed = true
    status.textContent = '下载没完成，点麦克风重试'
  }
  mic.disabled = false
}
resetMic()
void init()
if (import.meta.env.PROD && 'serviceWorker' in navigator)
  void navigator.serviceWorker.register(root + 'sw.js')
