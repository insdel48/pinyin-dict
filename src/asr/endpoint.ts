// 每个音频块 40 ms。
const ms = (n: number) => Math.round(n / 40)
/** 说完停这么久就出结果。 */
export const PAUSE = 520

export class Endpoint {
  private floor = 0.003
  private peak = 0.02
  private loud = 0
  private quiet = 0
  private elapsed = 0
  private last: number[] = []
  heard = false

  private asked = 0

  /** 停下来了却没认出音。识别比声音晚小半秒，先多问几次；还没有，就是碰桌子、咳嗽，重新等开口。 */
  again() {
    if (++this.asked < ms(400)) return
    this.heard = false
    this.loud = this.quiet = this.asked = 0
  }

  update(rms: number) {
    this.elapsed++
    // 手指碰屏幕那一下很响但只有一瞬，不拿它当读音的大小。
    this.peak = Math.max(this.peak * 0.99, Math.min(rms, this.last.at(-1) ?? 0))
    this.last = [...this.last, rms].slice(-ms(PAUSE))
    // 停口后手机会自动放大环境声，所以拿刚才读的声音作比，不能只看有没有声音。
    const voiced = rms > Math.max(0.0015, this.floor * 3, this.peak * 0.25)
    if (!voiced) this.floor += (rms - this.floor) * (rms < this.floor ? 0.3 : 0.01)
    this.loud = voiced ? this.loud + 1 : 0
    this.quiet = voiced ? 0 : this.quiet + 1
    if (!this.heard && this.loud >= 2) {
      this.heard = true
      this.elapsed = this.asked = 0
    }
    // 四周一直有响声（风扇、空调）：停口这么久都又平又比读音小，也是说完了。
    const top = Math.max(...this.last)
    const steady = this.last.length === ms(PAUSE) && top < this.peak * 0.5 && top < Math.min(...this.last) * 1.6
    return {
      level: Math.min(1, rms / this.peak),
      /** 说完了，或者一直没开口。 */
      done: (this.heard && (steady || this.quiet >= ms(PAUSE))) || this.elapsed >= ms(6500),
    }
  }
}
