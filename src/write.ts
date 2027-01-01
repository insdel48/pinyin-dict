import { copy } from './copy'
import { paint } from './data/sounds'
import { firstFetch } from './offline'
import type { Ink, Point } from './recognize'

type Match = { letter: string; key: string }
let worker: Worker | undefined
let loading = false
let revision = 0
const ink: Ink = []
let choices: Match[] | undefined

export async function prepareWriting() {
  if (loading) return
  loading = true
  try {
    const bytes = await (await firstFetch('data/strokes.bin')).arrayBuffer()
    worker = new Worker(new URL('./write.worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = ({ data }) => {
      if (data.id !== revision) return
      choices = data.choices
      show()
    }
    worker.postMessage(bytes, [bytes])
    if (ink.length) match()
  } catch {
    loading = false
  }
}
function show() {
  const list = document.querySelector<HTMLElement>('body > main .matches')
  if (!list) return
  list.innerHTML = !ink.length
    ? copy.trace
    : !choices
      ? ''
      : !choices.length
        ? copy.noMatch
        : choices
            .map(
              ({ letter, key }) =>
                `<button data-open="${key}" data-letter="${letter}"><span class="py">${paint(key)}</span><span>${letter}</span></button>`,
            )
            .join('')
}
function match() {
  revision++
  choices = undefined
  if (ink.length && worker) worker.postMessage({ id: revision, ink })
  else show()
}
export function writePage(main: HTMLElement, fresh = false) {
  if (fresh) {
    ink.length = 0
    match()
  }
  main.innerHTML = `<section class="writing">
    <svg class="pad card" viewBox="0 0 1000 1000" aria-label="${copy.write}">
      <rect x="43" y="43" width="914" height="914" rx="12" />
      <path d="M43 500H957M500 43V957" stroke-dasharray="15 13"/>
      <g stroke="currentColor" stroke-width="29" stroke-linecap="round" stroke-linejoin="round"></g>
    </svg>
    <div><button data-undo>${copy.undo}</button><button data-clear>${copy.clear}</button></div>
    </section><section class="matches" aria-live="polite"></section>`
  const pad = main.querySelector('svg')!,
    marks = pad.querySelector('g')!
  const undo = main.querySelector<HTMLButtonElement>('[data-undo]')!
  const clear = main.querySelector<HTMLButtonElement>('[data-clear]')!
  let active: number | undefined
  let line: Point[] = []
  function draw(points: Point[]) {
    const stroke = document.createElementNS('http://www.w3.org/2000/svg', 'polyline')
    stroke.setAttribute('points', points.join(' '))
    marks.append(stroke)
    return stroke
  }
  let stroke: SVGPolylineElement
  function buttons() {
    clear.disabled = undo.disabled = !ink.length
  }
  function add(e: PointerEvent) {
    const box = pad.getBoundingClientRect()
    const coord = (n: number) => Math.round(Math.max(0, Math.min(1000, (n * 1000) / box.width)))
    const x = coord(e.clientX - box.left),
      y = coord(e.clientY - box.top)
    const last = line.at(-1)
    if (last && Math.hypot(x - last[0], y - last[1]) < 2) return
    line.push([x, y])
    const point = pad.createSVGPoint()
    point.x = x
    point.y = y
    stroke.points.appendItem(point)
  }
  pad.onpointerdown = (e) => {
    if (
      active !== undefined ||
      e.button !== 0 ||
      (e.pointerType === 'touch' && Math.max(e.width, e.height) > 55)
    )
      return
    pad.setPointerCapture(e.pointerId)
    active = e.pointerId
    line = []
    stroke = draw(line)
    add(e)
  }
  pad.onpointermove = (e) => {
    if (active !== e.pointerId) return
    for (const p of e.getCoalescedEvents?.() ?? []) add(p)
    add(e)
  }
  pad.onpointerup = (e) => {
    if (active !== e.pointerId) return
    add(e)
    active = undefined
    if (line.length === 1) {
      // 点一下也能写出「点」。
      const [x, y] = line[0]
      line.push([x + 8, y + 10])
      stroke.setAttribute('points', line.join(' '))
    }
    ink.push(line)
    buttons()
    match()
  }
  pad.onlostpointercapture = pad.onpointercancel = (e) => {
    if (active === e.pointerId) {
      active = undefined
      stroke.remove()
    }
  }
  undo.onclick = clear.onclick = (e) => {
    if (active !== undefined) return
    ink.length = e.currentTarget === clear ? 0 : ink.length - 1
    while (marks.childElementCount > ink.length) marks.lastChild!.remove()
    buttons()
    match()
  }
  ink.forEach(draw)
  buttons()
  show()
}
