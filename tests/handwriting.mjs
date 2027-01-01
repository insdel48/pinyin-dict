import { readFileSync } from 'node:fs'
import { recognizer, unpack } from '../src/recognize.ts'
const entries = unpack(readFileSync('public/data/strokes.bin'))
const search = recognizer(entries)
let seed = 20270101
function random() {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
  return seed / 4294967296
}
const jitter = (n) => (random() * 2 - 1) * n
// 在原始折线上加点、抖动，整字挤压、倾斜，每一笔另有偏移、伸缩和起收笔误差。
function distort(lines, mode) {
  const scale = 0.18 + random() * 0.68,
    x0 = random() * 100,
    y0 = random() * 100
  const sx = 1 + jitter(0.24),
    sy = 1 + jitter(0.24),
    slant = jitter(0.18),
    tilt = jitter(0.13)
  const ink = lines.map((line) => {
    const dx = jitter(8),
      dy = jitter(8),
      a = 1 + jitter(0.12),
      b = 1 + jitter(0.12)
    const points = []
    function add(x, y, tip) {
      const u = x + (x - line[0][0]) * (a - 1) + dx + jitter(1.6) + (tip ? jitter(5) : 0)
      const v = y + (y - line[0][1]) * (b - 1) + dy + jitter(1.6) + (tip ? jitter(5) : 0)
      points.push([x0 + scale * (sx * u + slant * v), y0 + scale * (sy * v + tilt * u)])
    }
    add(...line[0], true)
    for (let i = 1; i < line.length; i++) {
      const [x, y] = line[i - 1],
        [u, v] = line[i]
      const n = Math.ceil(Math.hypot(x - u, y - v) / 12) || 1
      for (let k = 1; k <= n; k++)
        add(x + ((u - x) * k) / n, y + ((v - y) * k) / n, k === n && i === line.length - 1)
    }
    return points
  })
  if (mode !== '轻度') {
    for (let i = ink.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1))
      ;[ink[i], ink[j]] = [ink[j], ink[i]]
    }
    const changes = () => Math.max(1, Math.round(lines.length * (0.16 + random() * 0.1)))
    if (mode === '倒笔') return ink.map((line) => line.reverse())
    const joins = mode === '净断笔' ? 0 : changes(),
      splits = mode === '净连笔' ? 0 : changes()
    for (let k = 0; k < joins && ink.length > 1; k++) {
      const j = Math.floor(random() * (ink.length - 1))
      ink.splice(j, 2, ink[j].concat(ink[j + 1]))
    }
    for (let k = 0; k < splits; k++) {
      const choices = ink.filter((line) => line.length >= 4)
      if (!choices.length) break
      const line = choices[Math.floor(random() * choices.length)]
      const i = Math.floor(line.length * (0.5 + jitter(0.2)))
      ink.splice(ink.indexOf(line), 1, line.slice(0, i + 1), line.slice(i))
    }
  }
  return ink
}
const groups = ['已己巳', '未末', '土士', '人入', '日曰', '大太犬']
const src = process.argv[2] || '../gen/strokes/package'
const samples = entries.map(({ letter, ink }) => {
  const file = src + '/' + letter + '.json'
  return [
    letter,
    '旸旻玥珺璟'.includes(letter)
      ? ink
      : JSON.parse(readFileSync(file)).medians.map((line) => line.map(([x, y]) => [x / 4, (900 - y) / 4])),
  ]
})
for (const mode of ['标准', '轻度', '重度', '净连笔', '净断笔', '倒笔']) {
  let first = 0,
    eight = 0,
    ms = 0
  const similar = groups.map(() => [0, 0, 0])
  for (const [letter, ink] of samples) {
    const input = mode === '标准' ? ink : distort(ink, mode)
    if (mode === '净连笔' && ink.length > 1 && input.length >= ink.length) throw Error(letter)
    if (mode === '净断笔' && input.length <= ink.length) throw Error(letter)
    const start = performance.now()
    const list = search(input).map((x) => x.letter)
    ms += performance.now() - start
    first += list[0] === letter
    eight += list.includes(letter)
    groups.forEach((g, i) => {
      if (!g.includes(letter)) return
      similar[i][0] += list[0] === letter
      similar[i][1] += list.includes(letter)
      similar[i][2] += [...g].every((c) => list.includes(c))
      if (![...g].every((c) => list.includes(c))) console.log(letter, list.join(''))
    })
  }
  console.log(
    mode,
    samples.length,
    first,
    eight,
    ...[first, eight].map((n) => ((100 * n) / samples.length).toFixed(2) + '%'),
    ms / samples.length,
    'ms',
  )
  if (
    (mode === '轻度' && (first / samples.length < 0.9 || eight / samples.length < 0.98)) ||
    (!['标准', '轻度'].includes(mode) && eight / samples.length < 0.92) ||
    groups.some((g, i) => similar[i][2] !== g.length)
  )
    process.exitCode = 1
  console.log(groups.map((g, i) => g + ' ' + similar[i].join('/')).join(' '))
}
