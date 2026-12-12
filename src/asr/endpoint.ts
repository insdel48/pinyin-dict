// 16 kHz，AudioWorklet 每次送来 40 ms。长元音不能算进背景噪声。
export class Endpoint {
  private floor = 0.003
  private peak = 0.02
  private loud = 0
  private quiet = 0
  heard = false

  update(rms: number) {
    this.peak = Math.max(this.peak * 0.98, rms)
    const voiced = rms > Math.max(0.0015, this.floor * 3, this.peak * 0.045)
    if (!voiced) this.floor += (rms - this.floor) * (rms < this.floor ? 0.3 : 0.01)
    this.loud = voiced ? this.loud + 1 : 0
    if (this.loud >= 2) this.heard = true
    this.quiet = voiced ? 0 : this.quiet + 1
    return { level: rms / this.peak, done: this.heard && this.quiet >= 8 }
  }
}
