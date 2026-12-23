// 全部动效只有四种：进场、离场、滑过去、飞过去。时长和曲线只在 style.css 的 :root 里定。
export const reduced = matchMedia('(prefers-reduced-motion: reduce)')
const styles = getComputedStyle(document.documentElement)
// 生产构建会把 340ms 压缩为 .34s，Web Animations API 始终使用毫秒。
const ms = (property: string) => {
  const value = styles.getPropertyValue(property).trim()
  return parseFloat(value) * (value.endsWith('ms') ? 1 : 1000)
}
export const duration = {
  exit: ms('--exit'),
  swap: ms('--swap'),
  move: ms('--move'),
  flight: ms('--flight'),
  demo: ms('--demo'),
}
const curve = styles.getPropertyValue('--curve')
type Options = { time?: number; delay?: number; pseudo?: string; id?: string; fill?: FillMode }
function play(el: Element, frames: Keyframe[], o: Options = {}) {
  return el.animate(frames, {
    duration: o.time ?? duration.swap,
    delay: o.delay ?? 0,
    easing: curve,
    fill: o.fill ?? 'backwards',
    pseudoElement: o.pseudo,
    id: o.id ?? '',
  })
}

export type Box = { x: number; y: number; width: number; height: number }
// 眼睛此刻看到的位置，包括还没走完的动画，所以再点一次能从半路接上。
export function seen(el: Element, pseudo?: string): Box {
  const r = el.getBoundingClientRect()
  const box = { x: r.x + r.width / 2, y: r.y + r.height / 2, width: r.width, height: r.height }
  if (!pseudo) return box
  const t = new DOMMatrixReadOnly(getComputedStyle(el, pseudo).transform)
  return { x: box.x + t.e, y: box.y + t.f, width: r.width * t.a, height: r.height * t.d }
}

// 落定以后的位置：外层卡片还在进场时，先拨到终点量完再拨回来。
function settled<T>(el: Element, measure: () => T): T {
  const moving: [Animation, CSSNumberish | null][] = []
  for (let n: Element | null = el.parentElement; n; n = n.parentElement)
    for (const a of n.getAnimations()) {
      const end = a.effect?.getComputedTiming().endTime
      if (typeof end !== 'number' || !Number.isFinite(end) || a.playState !== 'running') continue
      moving.push([a, a.currentTime])
      a.currentTime = end - 0.01
    }
  const result = measure()
  for (const [a, time] of moving) a.currentTime = time
  return result
}

/** 新内容出现。旧画面还在淡就让它先走，两层字不叠在一起。减少动态效果时只淡入。 */
export function enter(els: Iterable<Element | null>, from = 'translateY(12px)', time = duration.swap, step = 0) {
  let i = 0
  const wait = [...ghosts.keys()].some((g) => g.inert) ? (duration.exit * 2) / 3 : 0
  for (const el of els)
    if (el)
      play(
        el,
        reduced.matches ? [{ opacity: 0 }, { opacity: 1 }] : [{ opacity: 0, transform: from }, { opacity: 1, transform: 'none' }],
        { time: reduced.matches ? duration.exit : time, delay: reduced.matches ? 0 : wait + step * i++ },
      )
}

/** 同一件东西换了位置或大小，从原处滑过去。 */
export function glide(el: Element, from: Box, pseudo?: string, time = duration.move) {
  for (const a of el.getAnimations({ subtree: !!pseudo })) if (a.id === 'glide') a.cancel()
  if (reduced.matches || !from.width) return
  const to = settled(el, () => seen(el, pseudo))
  const x = from.x - to.x,
    y = from.y - to.y
  if (!to.width || (Math.abs(x) < 1 && Math.abs(y) < 1 && Math.abs(from.width - to.width) < 1)) return
  return play(
    el,
    [
      { transform: `translate(${x}px,${y}px) scale(${from.width / to.width},${from.height / to.height})` },
      { transform: 'none' },
    ],
    { time, pseudo, id: 'glide' },
  )
}

/** 选中框从旧的那个滑到新的那个。 */
export function pick(root: ParentNode, chosen: string, change: () => void) {
  const old = root.querySelector(chosen)
  const from = old && seen(old, '::before')
  change()
  const now = root.querySelector(chosen)
  if (!now || now === old) return
  if (from) glide(now, from, '::before')
  else play(now, [{ opacity: 0 }, { opacity: 1 }], { pseudo: '::before', time: duration.exit })
}

// 每个替身连同它的收尾。打断时也要收尾，不然真的那个字会一直藏着。
const ghosts = new Map<HTMLElement, () => void>()
const clear = (ghost: HTMLElement) => {
  ghosts.get(ghost)?.()
  ghosts.delete(ghost)
  ghost.remove()
}
export function clearGhosts() {
  for (const ghost of [...ghosts.keys()]) clear(ghost)
}
function fade(ghost: HTMLElement, opacity: string) {
  ghost.inert = true
  ghost.ariaHidden = 'true'
  ghosts.set(ghost, () => {})
  play(ghost, [{ opacity }, { opacity: 0 }], { time: duration.exit, fill: 'both' }).onfinish = () => clear(ghost)
}
const place = (el: HTMLElement, r: { left: number; top: number; width: number; height: number }) => {
  for (const k of ['left', 'top', 'width', 'height'] as const) el.style[k] = r[k] + 'px'
}
// 复制出来的画面不带滚动位置，照原样滚过去。
function scrolled(from: Element, to: Element) {
  const now = to.querySelectorAll(rolling)
  from.querySelectorAll(rolling).forEach((el, i) => now[i].scrollTo(el.scrollLeft, el.scrollTop))
}
const rolling = '.letters,.chars,.story'
/** 离场：旧画面留在原位很快淡掉。page 是它所在页面的类名，样式靠它匹配。 */
export function leave(el: HTMLElement, page: string) {
  if (reduced.matches || !el.offsetWidth || !el.childNodes.length) return
  const ghost = document.createElement('div')
  ghost.className = 'ghost ' + page
  const copy = el.cloneNode(true) as HTMLElement
  // 还没进场完就离开：从眼前的样子开始淡，不先跳到终点。
  Array.from(el.children).forEach((child, i) => {
    const { opacity, transform } = getComputedStyle(child)
    Object.assign((copy.children[i] as HTMLElement).style, { opacity, transform })
  })
  ghost.append(copy)
  place(ghost, el.getBoundingClientRect())
  document.body.append(ghost)
  scrolled(el, copy)
  fade(ghost, getComputedStyle(el).opacity)
}
/** 卡片里的内容要换：旧内容先留在同一张卡片上淡掉。 */
export function leaveInside(card: HTMLElement, shown: string) {
  if (reduced.matches) return
  const part = card.querySelector(shown)
  const ghost = card.cloneNode(true) as HTMLElement
  ghost.classList.add('ghost', 'inside')
  const { offsetLeft: left, offsetTop: top, offsetWidth: width, offsetHeight: height } = card
  place(ghost, { left, top, width, height })
  card.after(ghost)
  ghost.scrollTop = card.scrollTop
  scrolled(card, ghost)
  fade(ghost, part ? getComputedStyle(part).opacity : '1')
}

/** 字从点的地方飞到它的新位置。飞的是替身，落地后换成真的。 */
export function fly(target: HTMLElement, from: DOMRect) {
  const to = settled(target, () => target.getBoundingClientRect())
  if (reduced.matches || !from.width || !to.width) return
  const s = getComputedStyle(target)
  const ghost = document.createElement('div')
  ghost.className = 'ghost flyer'
  ghost.textContent = target.textContent
  ghost.style.font = `${s.fontSize}/${to.height}px ${s.fontFamily}`
  place(ghost, to)
  ghost.ariaHidden = 'true'
  document.body.append(ghost)
  const x = from.x + from.width / 2 - to.x - to.width / 2,
    y = from.y + from.height / 2 - to.y - to.height / 2
  const hide = play(target, [{ opacity: 0 }, { opacity: 0 }], { time: duration.flight, fill: 'both' })
  ghosts.set(ghost, () => hide.cancel())
  play(
    ghost,
    [{ transform: `translate(${x}px,${y}px) scale(${from.width / to.width})` }, { transform: 'none' }],
    { time: duration.flight, fill: 'both' },
  ).onfinish = () => clear(ghost)
}

/** 没听清：麦克风轻轻摇一下头。 */
export function shake(el: Element) {
  if (reduced.matches) return
  play(el, [0, -7, 6, -4, 2, 0].map((x) => ({ transform: `translateX(${x}px)` })), { time: duration.flight })
}
