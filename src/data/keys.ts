export type Entry = { w: [string, string][]; e: string; ep: string; pic?: string }
export type Dict = {
  syllables: Record<string, { p: string; c: string[] }>
  entries: Record<string, Entry>
}
/** 词语的意思：「词|拼音」→［解释，逐字拼音］。 */
export type Glossary = Record<string, [string, string]>
export const glossKey = (word: string, pinyin: string) => word + '|' + pinyin.trim()
export const wordKey = (word: string, pinyin: string) => word + '-' + pinyin.trim().replaceAll(' ', '-')
// FNV-1a 64，与 tools/voice/make.py 共用 UTF-8 字节顺序。
export function expKey(char: string, key: string, text: string) {
  let hash = 14695981039346656037n
  for (const b of new TextEncoder().encode(text))
    hash = BigInt.asUintN(64, (hash ^ BigInt(b)) * 1099511628211n)
  return [char, key, hash.toString(16).padStart(16, '0')].join('-')
}
export const base = (key: string) => key.replace(/[1-5]$/, '')
export const initial = (s: string) =>
  s.match(/^(?:[zcs]h|[bpmfdtnlgkhjqxrzcswy])(?=[aeiouv])/)?.[0] ?? ''
export function tone(key: string) {
  const s = base(key).replace('v', 'ü'),
    n = Number(key.at(-1))
  if (!(n >= 1 && n <= 4)) return s
  const i = s.includes('a')
    ? s.indexOf('a')
    : s.includes('e')
      ? s.indexOf('e')
      : s.includes('ou')
        ? s.indexOf('o')
        : Math.max(0, s.search(/[iouü][^iouü]*$/))
  return (s.slice(0, i + 1) + '\u0304\u0301\u030c\u0300'[n - 1] + s.slice(i + 1)).normalize()
}
export function fromTone(p: string) {
  const s = p.normalize('NFD'),
    mark = s.match(/[\u0304\u0301\u030c\u0300]/)?.[0]
  return (
    s
      .replace(mark ?? '', '')
      .normalize()
      .replace('ü', 'v')
      .replace('ɑ', 'a')
      .replace('ɡ', 'g') + (mark ? '\u0304\u0301\u030c\u0300'.indexOf(mark) + 1 : 5)
  )
}
export function wordIndex(dict: Dict) {
  const words = new Map<string, string[]>()
  for (const { w } of Object.values(dict.entries))
    for (const [word, p] of w) {
      const keys = p.trim().split(/\s+/).map(fromTone)
      if (keys.length < 2 || keys.length > 3) continue
      const id = keys.join(' '),
        list = words.get(id) ?? []
      if (!list.includes(word)) list.push(word)
      words.set(id, list)
    }
  return words
}
// 词典里读轻声的字，单独念时孩子常会读回原调。
export function matchWords(index: Map<string, string[]>, keys: string[]) {
  const exact = index.get(keys.join(' '))
  if (exact) return exact
  const found: string[] = []
  for (const [id, items] of index) {
    const parts = id.split(' ')
    if (
      parts.length === keys.length &&
      parts.every((p, i) => p === keys[i] || (p.endsWith('5') && base(p) === base(keys[i])))
    )
      found.push(...items)
  }
  return [...new Set(found)]
}
