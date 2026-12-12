import { reduced } from './motion'

export const syllablePath = (key: string) => 'audio/syl/' + key + '.mp3'
export function comparison(rows: string[], key: string) {
  return rows.length > 1 ? rows.map((s) => s + key.at(-1)) : [1, 2, 3, 4].map((n) => rows[0] + n)
}

export class Player {
  private audio?: HTMLAudioElement
  private frame = 0
  private finish?: () => void
  media = new Set<string>()
  constructor(private blocked: () => boolean) {}
  get playing() {
    return !!this.audio
  }
  stop() {
    this.audio?.pause()
    this.audio = undefined
    this.finish?.()
    this.finish = undefined
    cancelAnimationFrame(this.frame)
    document.querySelectorAll('.playing').forEach((n) => n.classList.remove('playing'))
  }
  private highlight(a: HTMLAudioElement, k: string) {
    document.querySelector(`.cell[data-key="${k}"]`)?.classList.add('playing')
    document.querySelector(`[data-switch="${k.slice(0, -1)}"]`)?.classList.add('playing')
    const line = document.querySelector<SVGPathElement>('#line' + k.at(-1))
    if (!line) return
    const dot = line.nextElementSibling!,
      length = line.getTotalLength()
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
  async play(...paths: string[]) {
    this.stop()
    for (const path of paths) {
      if (this.blocked()) return
      if (!this.media.has(path.normalize())) continue
      const a = (this.audio = new Audio(import.meta.env.BASE_URL + path))
      const key = path.match(/^audio\/syl\/(.+)\.mp3$/)?.[1]
      if (
        import.meta.env.PROD &&
        !key &&
        navigator.serviceWorker &&
        !navigator.serviceWorker.controller
      ) {
        // 首次安装期间页面还未受服务工作线程控制，激活后补存这次听过的内容。
        a.onplaying = () => void navigator.serviceWorker.ready.then(() => fetch(a.src)).catch(() => {})
      }
      if (key)
        a.onplaying = () => {
          if (this.audio === a) this.highlight(a, key)
        }
      await new Promise<void>((resolve) => {
        this.finish = resolve
        a.onended = a.onerror = () => resolve()
        a.play().catch(() => resolve())
      })
      if (this.audio !== a) return
      this.stop()
    }
  }
}
