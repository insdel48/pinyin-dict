import type { Voice } from './dict_voice.js'

export function unpack(data: Uint8Array) {
  const rows: Uint8Array[] = []
  for (let i = 32; i < data.length; ) {
    const size = data[i++]
    rows.push(data.subarray(i, i + size))
    i += size
  }
  return rows
}

export function* synth(voice: Voice, row: Uint8Array) {
  const cut = row.indexOf(0)
  const parts = cut < 0 ? [row] : [row.subarray(0, cut), row.subarray(cut + 1)]
  for (const part of parts) {
    const pcm = voice.speak(Uint8Array.of(1, ...part, 2), 0.545, -0.008, 0.79)
    let start = 0, end = pcm.length
    while (start < end && Math.abs(pcm[start]) < 0.006) start++
    while (end > start && Math.abs(pcm[end-1]) < 0.006) end--
    start = Math.max(0, start - 600)
    end = Math.min(pcm.length, end + 720)
    const isFirstSplit = part === parts[0] && cut >= 0
    const longPause = isFirstSplit && cut > 0 && row[cut - 1] >= 7 && row[cut - 1] <= 10
    // 逗号等标点处用长停顿（8000），非标点切分处用约 100 ms 短停顿（1100 + 前后保留 1320 ≈ 100 ms）
    const audio = new Float32Array(end - start + (longPause ? 8000 : isFirstSplit ? 1100 : 2700))
    // 轻提清辅音，增益随频率平缓上升，高频约 +2.5 dB。
    let low = 0
    for (let i=start;i<end;i++){
      low += 0.25*(pcm[i]-low)
      pcm[i]+=0.38*(pcm[i]-low)
    }
    let sum = 0
    for(let i=start;i<end;i++) sum+=pcm[i]*pcm[i]
    const gain = sum > 0 ? 0.159 * Math.sqrt((end-start)/sum) : 0
    for(let i=start;i<end;i++){
      const x = pcm[i]*gain
      audio[i-start]=Math.abs(x)<0.7?x:Math.sign(x)*(0.7+0.26*Math.tanh((Math.abs(x)-0.7)/0.26))
    }
    yield audio
  }
}
