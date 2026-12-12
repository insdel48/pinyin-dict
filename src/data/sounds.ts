import { base, initial, tone } from './keys'
export const pairs = [
  ['zh', 'z'],
  ['ch', 'c'],
  ['sh', 's'],
  ['n', 'l'],
  ['f', 'h'],
]
const nasal = /(?:an|en|in)g?$/
export function contrasts(s: string) {
  const h = initial(s),
    pair = pairs.find((p) => p.includes(h))
  return [pair ? h : '', nasal.test(s) ? (s.endsWith('ng') ? 'ng' : '-n') : ''].filter(Boolean)
}
export function similar(key: string, bases: Set<string>) {
  const s = base(key),
    h = initial(s),
    pair = pairs.find((p) => p.includes(h))
  const rows = [s]
  if (pair) rows.push(pair.find((x) => x !== h) + s.slice(h.length))
  if (nasal.test(s)) rows.push(...rows.map((x) => (x.endsWith('g') ? x.slice(0, -1) : x + 'g')))
  return rows.filter((x) => bases.has(x))
}
export function paint(key: string) {
  const [h, n] = [initial(base(key)), base(key).endsWith('ng') ? 'ng' : '-n']
  const types = contrasts(base(key))
  const first = types.includes(h) ? h : '',
    last = types.includes(n) ? n.replace('-', '') : ''
  const text = tone(key)
  const mark = (s: string, k: string) => (s ? '<b class="sound ' + k + '">' + s + '</b>' : '')
  return mark(first, h) + text.slice(first.length, text.length - last.length) + mark(last, n)
}
