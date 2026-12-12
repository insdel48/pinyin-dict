import { base, initial, tone, matchWords } from '../data/keys'
import keys from './keys.json'
export type Candidate = { key: string; p: number }
export type Result = { silent: true } | { syllables: string[]; candidates: Candidate[]; words: string[] }
export const unclear = (c: Candidate[]) => !c.length || c[0].p < 0.18
export const uncertain = (c: Candidate[]) => c.length > 1 && c[0].p < 0.55
export function units(key: string) {
  const head = initial(key),
    tail = tone(key).slice(head.length)
  return head ? [head, tail] : [tail]
}
export function lexicon(tokens: string, words: Map<string, string[]>, extra: string[] = []) {
  const ids = new Map(
    tokens
      .trim()
      .split(/\r?\n/)
      .map((l) => {
        const [s, i] = l.split(/\s+/)
        return [s, Number(i)]
      }),
  )
  const all = new Set([...keys, ...extra, ...Array.from(words.keys()).flatMap((s) => s.split(' '))])
  const entries = new Map<string, number[]>()
  for (const k of all) {
    const seq = units(k).map((s) => ids.get(s))
    if (seq.every((x): x is number => x !== undefined && x >= 72)) entries.set(k, seq)
  }
  return entries
}
export function spelling(s: string[]) {
  if (s.length !== 3) return s
  const [a, b, c] = s.map(base),
    h = initial(c),
    r = c.slice(h.length)
  const finals: Record<string, string> = {
    i: 'yi',
    in: 'yin',
    ing: 'ying',
    iu: 'you',
    u: 'wu',
    ui: 'wei',
    un: 'wen',
    v: 'yu',
    ve: 'yue',
    ie: 'ye',
    iong: 'yong',
  }
  const names: Record<string, string> = {
    b: 'bo',
    p: 'po',
    m: 'mo',
    f: 'fo',
    d: 'de',
    t: 'te',
    n: 'ne',
    l: 'le',
    g: 'ge',
    k: 'ke',
    h: 'he',
  }
  const standalone = /^[jqx]u/.test(c) ? 'y' + r : (finals[r] ?? r.replace(/^i/, 'y').replace(/^u/, 'w'))
  return h && (a === h + 'i' || a === names[h] || a === h) && (b === standalone || b === r) ? [s[2]] : s
}
const add = (x: number, y: number) =>
  x === -Infinity ? y : y === -Infinity ? x : Math.max(x, y) + Math.log1p(Math.exp(-Math.abs(x - y)))
type Path = { history: number[]; keys: string[]; pending: number; score: number }
export type Row = (history: number[]) => ArrayLike<number>
export const context = (h: number[]) => h.at(-2)! * 300 + h.at(-1)!
const start = [-1, 0]
// Zipformer 的修改版 RNN-T 每帧至多吐一个单位。单音节共享前缀，任何前缀都不裁剪。
export class Search {
  private nodes = [{ history: start, parent: 0, key: '', score: 0 }]
  private suffix?: Float64Array
  private edges = new Map<number, Map<number, string>>()
  private beam: Path[] = [{ history: start, keys: [], pending: 0, score: 0 }]
  constructor(
    lex: Map<string, number[]>,
    private words: Map<string, string[]>,
  ) {
    const prefixes = new Map<number, number>()
    this.edges.set(0, new Map())
    for (const [key, seq] of lex) {
      let parent = 0
      if (seq.length === 2) {
        const h = seq[0]
        if (!prefixes.has(h)) {
          prefixes.set(h, this.nodes.length)
          this.nodes.push({ history: [0, h], parent: 0, key: '', score: -Infinity })
          this.edges.get(0)!.set(h, '')
          this.edges.set(h, new Map())
        }
        parent = prefixes.get(h)!
      }
      this.edges.get(seq.length === 2 ? seq[0] : 0)!.set(seq.at(-1)!, key)
      if (!key.endsWith('5'))
        this.nodes.push({ history: [...start, ...seq].slice(-2), parent, key, score: -Infinity })
    }
  }
  fork() {
    const copy = new Search(new Map(), this.words)
    copy.nodes = this.nodes.map((n) => ({ ...n }))
    copy.edges = this.edges
    copy.beam = this.beam
    copy.suffix = this.suffix?.slice()
    return copy
  }
  get parts() {
    return this.beam.find((p) => !p.pending && p.keys.length)?.keys ?? []
  }
  get histories() {
    return this.nodes.map((n) => n.history)
  }
  get beamHistories() {
    return this.beam.map((p) => p.history)
  }
  step(row: Row) {
    for (let i = this.nodes.length - 1; i >= 0; i--) {
      const n = this.nodes[i],
        parent = this.nodes[n.parent]
      const blank = row(n.history)[0],
        emit = i ? row(parent.history)[n.history[1]] : -Infinity
      n.score = add(n.score + blank, parent.score + emit)
      if (this.suffix) this.suffix[i] = add(this.suffix[i] + blank, this.suffix[n.parent] + emit)
    }
    const paths = new Map<string, Path>()
    function merge(path: Path) {
      const id = path.keys.join(' ') + ':' + path.pending
      const prev = paths.get(id)
      if (prev) prev.score = add(prev.score, path.score)
      else paths.set(id, path)
    }
    for (const path of this.beam) {
      const r = row(path.history)
      merge({ ...path, score: path.score + r[0] })
      if (path.keys.length === 3) continue
      for (const [id, key] of this.edges.get(path.pending)!) {
        if (r[id] < -16) continue
        merge({
          keys: key ? [...path.keys, key] : path.keys,
          pending: key ? 0 : id,
          score: path.score + r[id],
          history: [path.history[1], id],
        })
      }
    }
    this.beam = [...paths.values()].sort((a, b) => b.score - a.score).slice(0, 24)
    // 在第二个音节完成后，共用同一批 joiner 输出，单独累计整音的所有对齐。
    if (!this.suffix && this.beam[0]?.keys.length === 2) {
      this.suffix = new Float64Array(this.nodes.length).fill(-Infinity)
      this.suffix[0] = 0
    }
  }
  result(): Result {
    const complete = this.beam.find((p) => !p.pending && p.keys.length)
    const ranked = this.nodes
      .filter((n) => n.key && Number.isFinite(n.score))
      .sort((a, b) => b.score - a.score)
    if (!ranked.length || this.nodes[0].score > Math.max(complete?.score ?? -Infinity, ranked[0].score))
      return { silent: true }
    if (complete && complete.keys.length > 1) {
      const syllables = spelling(complete.keys)
      if (syllables.length === 1) {
        if (this.suffix) {
          const tail = this.nodes
            .map((n, i) => ({ key: n.key, score: this.suffix![i] }))
            .filter((n) => n.key)
            .sort((a, b) => b.score - a.score)
          if (tail[0].key === syllables[0] && Number.isFinite(tail[0].score)) return single(tail)
        }
        // 束内的不同前缀可以拼出同一个整音，将这些路径的概率合并。
        const finals = new Map<string, number>()
        for (const p of this.beam) {
          if (p.pending || p.keys.length !== 3) continue
          const last = p.keys[2]
          finals.set(last, add(finals.get(last) ?? -Infinity, p.score))
        }
        const candidates = Array.from(finals, ([key, score]) => ({ key, score })).sort(
          (a, b) => b.score - a.score,
        )
        return single(candidates)
      }
      const words = matchWords(this.words, syllables)
      return { syllables, candidates: [], words }
    }
    return single(ranked)
  }
}
function single(ranked: { key: string; score: number }[]): Result {
  const top = ranked.slice(0, 8),
    sum = top.reduce((s, x) => s + Math.exp(x.score - top[0].score), 0)
  return {
    syllables: [top[0].key],
    candidates: top.map((x) => ({ key: x.key, p: Math.exp(x.score - top[0].score) / sum })),
    words: [],
  }
}
