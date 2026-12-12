import { base } from '../data/keys'
import { spelling } from './decode'
import keys from './keys.json'

const names = new Set(
  'bo po mo fo de te ne le ge ke he ji qi xi zhi chi shi ri zi ci si yi wu yu a o e'.split(' '),
)
export function needsPause(parts: string[], durationMs: number) {
  if (parts.length === 1) return durationMs <= 360 && names.has(base(parts[0]))
  return parts.length === 2 && keys.some((k) => spelling([...parts, k]).length === 1)
}

// 每个音频块 40 ms。短暂停口时先试解码，继续发声便丢弃试解结果。
export class Endpoint {
  private floor = 0.003
  private peak = 0.02
  private loud = 0
  private quiet = 0
  private elapsed = 0
  private first = 0
  private hold = false
  private checked = false
  revision = 0
  heard = false

  preview(revision: number, parts: string[]) {
    if (revision !== this.revision) return false
    this.checked = true
    this.hold = needsPause(parts, (this.elapsed - this.quiet - this.first + 1) * 40)
    return true
  }

  update(rms: number) {
    this.elapsed++
    this.peak = Math.max(this.peak * 0.98, rms)
    const voiced = rms > Math.max(0.0015, this.floor * 3, this.peak * 0.045)
    if (!voiced) this.floor += (rms - this.floor) * (rms < this.floor ? 0.3 : 0.01)
    this.loud = voiced ? this.loud + 1 : 0
    if (!this.heard && this.loud >= 2) {
      this.first = this.elapsed - 1
      this.heard = true
    }
    if (voiced) {
      this.revision++
      this.checked = false
    }
    this.quiet = voiced ? 0 : this.quiet + 1
    return {
      level: rms / this.peak,
      peek: this.heard && this.quiet === 7,
      done: this.checked && this.quiet >= (this.hold ? 23 : 11),
    }
  }
}
