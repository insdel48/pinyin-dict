/** 刚才读的那一声：掐掉前后的空白，调到听得清，做成能放的声音。只留在这一页里，不存。 */
export function own(chunks: Float32Array[]) {
  const rms = chunks.map((x) => Math.sqrt(x.reduce((a, b) => a + b * b, 0) / x.length)),
    loud = Math.max(...rms) * 0.1
  // 一段 40 毫秒，前后各多留三段，开头的 sh、s 轻，别掐掉。
  const kept = chunks.slice(
    Math.max(0, rms.findIndex((r) => r > loud) - 3),
    rms.reduce((last, r, i) => (r > loud ? i : last), 0) + 4,
  )
  const pcm = kept.flatMap((x) => [...x]),
    gain = 0.8 / Math.max(0.01, ...kept.map((x) => x.reduce((a, b) => Math.max(a, Math.abs(b)), 0)))
  const view = new DataView(new ArrayBuffer(44 + pcm.length * 2))
  const text = (at: number, s: string) => [...s].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)))
  text(0, 'RIFF')
  view.setUint32(4, 36 + pcm.length * 2, true)
  text(8, 'WAVEfmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, 16000, true)
  view.setUint32(28, 32000, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  text(36, 'data')
  view.setUint32(40, pcm.length * 2, true)
  pcm.forEach((x, i) => view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, x * gain)) * 32767, true))
  return new Blob([view], { type: 'audio/wav' })
}
