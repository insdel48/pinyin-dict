export type Point = [number, number]
export type Ink = Point[][]
export function unpack(bytes: Uint8Array) {
  const decoder = new TextDecoder()
  const entries = []
  let i = bytes.indexOf(10) + 1
  while (i < bytes.length) {
    const end = bytes.indexOf(0, i)
    if (end < i + 4) throw Error('strokes.bin')
    const [letter, ...key] = decoder.decode(bytes.subarray(i, end))
    i = end + 1
    const ink: Ink = Array.from({ length: bytes[i++] }, () =>
      Array.from({ length: bytes[i++] }, () => [bytes[i++], bytes[i++]]),
    )
    entries.push({ letter, key: key.join(''), ink })
  }
  return entries
}

// 以字的外框为准，大部分宽高差拉平，保留扁、长和横竖单笔的区别。
function describe(ink: Ink) {
  let l = Infinity,
    t = Infinity,
    r = -Infinity,
    b = -Infinity
  for (const line of ink)
    for (const [x, y] of line) {
      l = Math.min(l, x)
      r = Math.max(r, x)
      t = Math.min(t, y)
      b = Math.max(b, y)
    }
  const w = r - l,
    h = b - t,
    size = Math.max(w, h) || 1
  const sx = 1 / (0.68 * w + 0.32 * size),
    sy = 1 / (0.68 * h + 0.32 * size)
  const field = new Float32Array(100)
  const strokes = new Float32Array(ink.length * 10)
  const directions = new Float32Array(ink.length * 2)
  let length = 0
  for (let j = 0; j < ink.length; j++) {
    const line = ink[j]
    let x = 0.5 + (line[0][0] - (r + l) / 2) * sx,
      y = 0.5 + (line[0][1] - (b + t) / 2) * sy
    const path = [[x, y, 0]]
    let d = 0
    for (let i = 1; i < line.length; i++) {
      const u = 0.5 + (line[i][0] - (r + l) / 2) * sx,
        v = 0.5 + (line[i][1] - (b + t) / 2) * sy
      const dx = u - x,
        dy = v - y,
        dist = Math.hypot(dx, dy)
      if (!dist) continue
      // 每段线按方向投到附近四格。方向不分正反，连笔只局部影响相交的格子。
      const angle = ((Math.atan2(dy, dx) * 4) / Math.PI + 4) % 4
      const a = Math.floor(angle),
        f = angle - a
      const n = Math.ceil(dist * 10)
      for (let k = 0; k < n; k++) {
        const px = (x + (dx * (k + 0.5)) / n) * 3.98 + 0.01,
          py = (y + (dy * (k + 0.5)) / n) * 3.98 + 0.01
        const ix = px | 0,
          iy = py | 0
        for (let oy = 0; oy <= 1; oy++)
          for (let ox = 0; ox <= 1; ox++) {
            const p = ((iy + oy) * 5 + ix + ox) * 4
            const weight = (dist / n) * (1 - Math.abs(px - ix - ox)) * (1 - Math.abs(py - iy - oy))
            field[p + a] += weight * (1 - f)
            field[p + ((a + 1) % 4)] += weight * f
          }
      }
      d += dist
      x = u
      y = v
      path.push([x, y, d])
    }
    length += d
    // 等弧长取五点，用于第二轮比较整笔的形状和位置。
    let q = 0
    for (let k = 0; k < 5; k++) {
      const m = (d * k) / 4
      while (q + 1 < path.length && path[q + 1][2] < m) q++
      const start = path[q],
        end = path[q + 1] || start,
        ratio = (m - start[2]) / (end[2] - start[2] || 1)
      for (let axis = 0; axis < 2; axis++)
        strokes[j * 10 + k * 2 + axis] = start[axis] + ratio * (end[axis] - start[axis])
    }
    const dx = x - path[0][0],
      dy = y - path[0][1]
    const norm = Math.hypot(dx, dy) || 1
    directions[2 * j] = dx / norm
    directions[2 * j + 1] = dy / norm
  }
  for (let i = 0; i < 100; i++) field[i] = Math.sqrt(field[i] / (length || 1))
  return { field, strokes, directions, length, size, count: ink.length, aspect: (w - h) / size }
}

// 双向找最近的一笔，不要求一一对应。截住孤立大误差，允许一笔断开或几笔相连。
function distance(a: Float32Array, b: Float32Array) {
  let sum = 0
  for (let i = 0; i < a.length; i += 10) {
    let best = 0.8
    for (let j = 0; j < b.length; j += 10) {
      let forward = 0,
        backward = 0
      for (let k = 0; k < 10; k += 2) {
        const x = a[i + k],
          y = a[i + k + 1]
        forward += (x - b[j + k]) ** 2 + (y - b[j + k + 1]) ** 2
        backward += (x - b[j + 8 - k]) ** 2 + (y - b[j + 9 - k]) ** 2
        if (forward >= best && backward >= best) break
      }
      best = Math.min(best, forward, backward)
    }
    sum += Math.sqrt(best)
  }
  return (sum / a.length) * 10
}
// 只写了开头几笔时，再从较长的字中找相似的开头。按这几笔自己的范围缩放，
// 偏旁即使写在格子中央也能匹配。这个补充结果不参与整字的无序匹配。
function prefixCost(a: Float32Array, b: Float32Array) {
  let l = 1,
    r = 0,
    t = 1,
    d = 0
  for (let i = 0; i < a.length; i += 2) {
    l = Math.min(l, b[i])
    r = Math.max(r, b[i])
    t = Math.min(t, b[i + 1])
    d = Math.max(d, b[i + 1])
  }
  const size = Math.max(r - l, d - t) || 1
  const sx = 1 / (0.68 * (r - l) + 0.32 * size),
    sy = 1 / (0.68 * (d - t) + 0.32 * size)
  let sum = 0
  for (let i = 0; i < a.length; i += 10) {
    let forward = 0,
      backward = 0
    for (let k = 0; k < 10; k += 2) {
      const x = 0.5 + (b[i + k] - (l + r) / 2) * sx,
        y = 0.5 + (b[i + k + 1] - (t + d) / 2) * sy
      forward += (a[i + k] - x) ** 2 + (a[i + k + 1] - y) ** 2
      backward += (a[i + 8 - k] - x) ** 2 + (a[i + 9 - k] - y) ** 2
    }
    sum += Math.min(forward, backward)
  }
  return Math.sqrt((sum * 2) / a.length)
}
// 笔画少时，一次连笔就可能改变整个轮廓。把两处明显折返之间的直线
// 也当作可能的过渡线。反过来，端点相接的两笔也尝试合为一笔。
function alternatives(ink: Ink, size: number) {
  const variants: Ink[] = []
  const span = (p: Point, q: Point) => Math.hypot(p[0] - q[0], p[1] - q[1])
  const pairs = ink.map((line) => [line, line.slice().reverse()])
  for (const [i, line] of ink.entries()) {
    for (let j = i + 1; j < ink.length; j++) {
      for (const a of pairs[i])
        for (const b of pairs[j]) {
          if (span(a.at(-1)!, b[0]) < size * 0.045)
            variants.push([...ink.filter((_, k) => k !== i && k !== j), a.concat(b)])
        }
    }
    const turns: number[] = []
    for (let j = 1; j < line.length - 1; j++) {
      let u = j - 1,
        v = j + 1
      while (u > 0 && span(line[u], line[j]) < size * 0.08) u--
      while (v < line.length - 1 && span(line[v], line[j]) < size * 0.08) v++
      const a = line[u],
        p = line[j],
        b = line[v]
      if ((p[0] - a[0]) * (b[0] - p[0]) + (p[1] - a[1]) * (b[1] - p[1]) < 0.45 * span(a, p) * span(p, b)) {
        if (!turns.length || span(p, line[turns.at(-1)!]) > size * 0.08) turns.push(j)
      }
    }
    for (let k = 1; k < turns.length; k++) {
      const u = turns[k - 1],
        v = turns[k]
      if (span(line[u], line[v]) < size * 0.14) continue
      variants.push([...ink.slice(0, i), line.slice(0, u + 1), line.slice(v), ...ink.slice(i + 1)])
    }
  }
  return variants
}
// 只用位置和方向比较结构，降低横竖长短差异的影响。所有字使用同一规则。
type Shape = ReturnType<typeof describe>
function structure(a: Shape, b: Shape) {
  let sum = 0
  for (let i = 0; i < a.count; i++) {
    let best = 0.3
    for (let j = 0; j < b.count; j++) {
      const dot = Math.abs(
        a.directions[2 * i] * b.directions[2 * j] + a.directions[2 * i + 1] * b.directions[2 * j + 1],
      )
      const dx = a.strokes[10 * i + 4] - b.strokes[10 * j + 4],
        dy = a.strokes[10 * i + 5] - b.strokes[10 * j + 5]
      best = Math.min(best, dx * dx + dy * dy + 0.45 * (1 - dot))
    }
    sum += Math.sqrt(Math.max(best, 0))
  }
  return sum / a.count
}
export function recognizer(entries: ReturnType<typeof unpack>) {
  const library = entries.map(({ letter, key, ink }) => ({ letter, key, ...describe(ink), score: 0 }))
  return lookup
  function lookup(ink: Ink) {
    if (!ink.length) return []
    const sample = describe(ink)
    if (
      !sample.length ||
      sample.length > Math.min(4 + sample.count * 1.25, 17 + sample.count * 0.5) ||
      sample.count > 36
    )
      return []
    const samples = [sample]
    if (ink.length <= 6)
      for (const variant of alternatives(ink, sample.size).slice(0, 8)) samples.push(describe(variant))
    const pool = []
    for (const item of library) {
      item.score = Infinity
      for (const shape of samples) {
        const gap = Math.abs(item.count - shape.count)
        if (gap > Math.max(3, shape.count * 0.55)) continue
        let diff = 0
        for (let i = 0; i < 100; i++) {
          const d = item.field[i] - shape.field[i]
          diff += d * d
        }
        item.score = Math.min(
          item.score,
          (shape === sample ? 0 : 0.09) +
            diff +
            0.045 * gap +
            0.085 * Math.abs(item.aspect - shape.aspect) +
            0.11 * Math.abs(Math.log(item.length / shape.length)),
        )
      }
      if (!Number.isFinite(item.score)) continue
      pool.push(item)
    }
    const order = (a: (typeof library)[number], b: (typeof library)[number]) => a.score - b.score
    const best = pool.sort(order).slice(0, 100)
    for (const item of best) {
      let cost = Infinity
      for (const shape of samples) {
        cost = Math.min(cost, distance(shape.strokes, item.strokes) + distance(item.strokes, shape.strokes))
      }
      item.score += 0.68 * cost
    }
    best.sort(order)
    if (!best.length) return []
    // 保留前五名直接按笔迹排出的候选，其余名额从通过门槛的字里按与首选的结构相似度补足。
    const leader = best[0]
    const limit = Math.min(1.32, leader.score + 1.15)
    const ranked = best.filter((x) => x.score <= limit)
    const direct = ranked.slice(0, 5)
    const extra = ranked.slice(5)
    for (const item of extra) {
      const gap = Math.abs(item.count - leader.count)
      const relation = structure(leader, item) + structure(item, leader)
      item.score += relation + 0.06 * gap
    }
    const choices = direct.concat(extra.sort(order).slice(0, 3))
    if (best[0].score > 0.55 && sample.count <= 10) {
      const starts = []
      for (const item of library) {
        if (item.count <= sample.count || choices.includes(item)) continue
        const cost = prefixCost(sample.strokes, item.strokes)
        if (cost < 0.155) starts.push({ item, cost: cost + 0.003 * (item.count - sample.count) })
      }
      starts.sort((a, b) => a.cost - b.cost)
      const keep = best[0].score > 1.05 ? 0 : Math.min(4, choices.length)
      choices.splice(keep, 0, ...starts.slice(0, 4).map((x) => x.item))
      choices.splice(8)
    }
    return choices.map(({ letter, key }) => ({ letter, key }))
  }
}
