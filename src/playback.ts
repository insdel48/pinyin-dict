import { reduced } from './motion'

export const syllablePath = (key: string) => 'audio/syl/' + key + '.mp3'

// 一个读完歇一下再读下一个，耳朵和眼睛都跟得上。
const rest = 160
export class Player {
  private audio?: HTMLAudioElement
  private frame = 0
  private turn = 0
  private busy = false
  private finish?: () => void
  /** 把正在读的标亮。页面重排后再调一次，接着亮。 */
  show?: () => void
  media = new Set<string>()
  constructor(private blocked: () => boolean) {}
  get playing() {
    return this.busy
  }
  stop() {
    this.turn++
    this.busy = false
    this.clear()
  }
  private clear() {
    this.audio?.pause()
    this.audio = undefined
    this.finish?.()
    this.finish = undefined
    this.show = undefined
    cancelAnimationFrame(this.frame)
    document.querySelectorAll('.playing').forEach((n) => n.classList.remove('playing'))
  }
  private highlight(a: HTMLAudioElement, k: string) {
    document
      .querySelectorAll(`body > main :is([data-key="${k}"],[data-sound="${k}"],[data-switch="${k.slice(0, -1)}"])`)
      .forEach((n) => n.classList.add('playing'))
    const line = document.querySelector<SVGPathElement>('body > main #line' + k.at(-1))
    if (!line) return
    const dot = line.nextElementSibling!,
      length = line.getTotalLength()
    cancelAnimationFrame(this.frame)
    const tick = () => {
      if (this.audio !== a) return
      const p = line.getPointAtLength(length * (a.currentTime / a.duration || 0))
      dot.setAttribute('cx', String(p.x))
      dot.setAttribute('cy', String(p.y))
      dot.classList.add('playing')
      if (!reduced.matches) this.frame = requestAnimationFrame(tick)
    }
    tick()
  }
  /** 从头读到尾返回 true，中途被停掉返回 false。 */
  async play(...paths: string[]) {
    this.stop()
    const turn = this.turn
    this.busy = true
    let first = true
    for (const path of paths) {
      if (!first) await new Promise((r) => setTimeout(r, rest))
      if (this.turn !== turn) return false
      if (this.blocked()) break
      const mine = path.startsWith('blob:')
      if (!mine && !this.media.has(path.normalize())) continue
      first = false
      const a = (this.audio = new Audio(mine ? path : import.meta.env.BASE_URL + path))
      const key = path.match(/^audio\/syl\/(.+)\.mp3$/)?.[1]
      if (
        import.meta.env.PROD &&
        !key &&
        !mine &&
        navigator.serviceWorker &&
        !navigator.serviceWorker.controller
      ) {
        // 首次安装期间页面还未受服务工作线程控制，激活后补存这次听过的内容。
        a.onplaying = () => void navigator.serviceWorker.ready.then(() => fetch(a.src)).catch(() => {})
      }
      a.addEventListener('playing', () => {
        if (this.audio !== a) return
        this.show = () => {
          if (key) this.highlight(a, key)
          else
            document
              .querySelectorAll<HTMLElement>('body > :is(main, footer, nav) [data-audio], body > main [data-audio], #mine')
              .forEach((n) => n.classList.toggle('playing', (n.dataset.audio ?? '').split(' ').includes(path)))
        }
        this.show()
      })
      await new Promise<void>((resolve) => {
        this.finish = resolve
        a.onended = a.onerror = () => resolve()
        a.play().catch(() => resolve())
      })
      if (this.audio !== a) return false
      this.clear()
    }
    if (this.turn !== turn) return false
    this.busy = false
    return true
  }
}
