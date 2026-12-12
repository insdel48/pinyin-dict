export const reduced = matchMedia('(prefers-reduced-motion: reduce)')
const styles = getComputedStyle(document.documentElement)
// 生产构建会把 650ms 压缩为 .65s，Web Animations API 始终使用毫秒。
const ms = (property: string) => {
  const value = styles.getPropertyValue(property).trim()
  return parseFloat(value) * (value.endsWith('ms') ? 1 : 1000)
}
export const duration = {
  move: ms('--move'),
  press: ms('--press'),
  flight: ms('--flight'),
  demo: ms('--demo'),
}
export function motion(el: Element, frames: Keyframe[], time = duration.move) {
  return el.animate(reduced.matches ? [{ opacity: 0.55 }, { opacity: 1 }] : frames, {
    duration: reduced.matches ? duration.press : time,
    easing: styles.getPropertyValue('--curve'),
  })
}

// 先读取正在播放的画面，再撤掉旧动画并测量新布局。
export function moveFrom(el: HTMLElement, from: DOMRect) {
  if (reduced.matches || !from.width) return
  const to = el.getBoundingClientRect()
  const x = from.left - to.left + (from.width - to.width) / 2
  const y = from.top - to.top + (from.height - to.height) / 2
  if (!x && !y && from.width === to.width) return
  return motion(
    el,
    [{ transform: `translate(${x}px,${y}px) scale(${from.width / to.width})` }, { transform: 'none' }],
    duration.flight,
  )
}
