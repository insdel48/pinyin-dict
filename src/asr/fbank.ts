// 把 16kHz 录音变成识别模型要的 80 维对数梅尔特征（和 Kaldi 默认算法一致：25ms 窗、10ms 步、Povey 窗、0.97 预加重）
const N = 512,
  LEN = 400,
  HOP = 160,
  BINS = 80
const win = Float32Array.from(
  { length: LEN },
  (_, i) => (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (LEN - 1))) ** 0.85,
)
const mel = (f: number) => 1127 * Math.log(1 + f / 700)
const bank = (() => {
  const lo = mel(20),
    step = (mel(7600) - lo) / (BINS + 1)
  return Array.from({ length: BINS }, (_, b) => {
    const l = lo + b * step,
      c = l + step,
      r = c + step,
      w = []
    let first = -1
    for (let i = 0; i < N / 2; i++) {
      const m = mel((i * 16000) / N)
      if (m > l && m < r) {
        if (first < 0) first = i
        w.push(m <= c ? (m - l) / step : (r - m) / step)
      }
    }
    return { first, w: Float32Array.from(w) }
  })
})()
const rev = Uint16Array.from({ length: N }, (_, i) => {
  let r = 0
  for (let b = 0; b < 9; b++) r |= ((i >> b) & 1) << (8 - b)
  return r
})
const cosT = Float64Array.from({ length: N / 2 }, (_, i) => Math.cos((2 * Math.PI * i) / N))
const sinT = Float64Array.from({ length: N / 2 }, (_, i) => -Math.sin((2 * Math.PI * i) / N))
function fft(re: Float64Array, im: Float64Array) {
  for (let s = 2; s <= N; s <<= 1) {
    const h = s >> 1,
      k = N / s
    for (let i = 0; i < N; i += s)
      for (let j = 0; j < h; j++) {
        const a = i + j,
          b = a + h,
          c = cosT[j * k],
          d = sinT[j * k]
        const x = re[b] * c - im[b] * d,
          y = re[b] * d + im[b] * c
        re[b] = re[a] - x
        im[b] = im[a] - y
        re[a] += x
        im[a] += y
      }
  }
}
export function fbank(x: Float32Array) {
  const n = x.length,
    frames = Math.floor((n + HOP / 2) / HOP),
    out = new Float32Array(frames * BINS)
  const f = new Float64Array(LEN),
    re = new Float64Array(N),
    im = new Float64Array(N)
  for (let t = 0; t < frames; t++) {
    const s = t * HOP + HOP / 2 - LEN / 2
    let sum = 0
    for (let i = 0; i < LEN; i++) {
      let j = s + i
      while (j < 0 || j >= n) j = j < 0 ? -j - 1 : 2 * n - 1 - j
      sum += f[i] = x[j]
    }
    const dc = sum / LEN
    for (let i = 0; i < LEN; i++) f[i] -= dc
    for (let i = LEN - 1; i > 0; i--) f[i] -= 0.97 * f[i - 1]
    f[0] -= 0.97 * f[0]
    re.fill(0)
    im.fill(0)
    for (let i = 0; i < N; i++) if (rev[i] < LEN) re[i] = f[rev[i]] * win[rev[i]]
    fft(re, im)
    for (let b = 0; b < BINS; b++) {
      const { first, w } = bank[b]
      let e = 0
      for (let i = 0; i < w.length; i++) {
        const k = first + i
        e += w[i] * (re[k] * re[k] + im[k] * im[k])
      }
      out[t * BINS + b] = Math.log(Math.max(e, 1.1920929e-7))
    }
  }
  return { data: out, frames }
}
