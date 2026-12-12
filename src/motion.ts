export const reduced = matchMedia('(prefers-reduced-motion: reduce)')
const styles = getComputedStyle(document.documentElement)
const ms = (property: string) => parseFloat(styles.getPropertyValue(property))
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
