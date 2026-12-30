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
  const sounds = [s]
  if (pair) sounds.push(pair.find((x) => x !== h) + s.slice(h.length))
  if (nasal.test(s)) sounds.push(...sounds.map((x) => (x.endsWith('g') ? x.slice(0, -1) : x + 'g')))
  return sounds.filter((x) => bases.has(x))
}
// 单独念声母、韵母时，老师教的那个音。
const names: Record<string, string> = {
  ...{ b: 'bo', p: 'po', m: 'mo', f: 'fo', d: 'de', t: 'te', n: 'ne', l: 'le', g: 'ge', k: 'ke', h: 'he' },
  ...{
    j: 'ji',
    q: 'qi',
    x: 'xi',
    zh: 'zhi',
    ch: 'chi',
    sh: 'shi',
    r: 'ri',
    z: 'zi',
    c: 'ci',
    s: 'si',
    y: 'yi',
    w: 'wu',
  },
}
const whole: Record<string, string> = {
  ...{
    i: 'yi',
    u: 'wu',
    v: 'yu',
    ui: 'wei',
    iu: 'you',
    ie: 'ye',
    ve: 'yue',
    in: 'yin',
    un: 'wen',
    vn: 'yun',
  },
  ...{
    ing: 'ying',
    ia: 'ya',
    iao: 'yao',
    ian: 'yan',
    iang: 'yang',
    iong: 'yong',
    ua: 'wa',
    uo: 'wo',
    uai: 'wai',
  },
  ...{ uan: 'wan', uang: 'wang', van: 'yuan' },
}
/** 声母读呼读音，韵母读它自成音节时的音。没有录第一声的，用有的那一声。 */
export function letterSound(
  field: 'head' | 'final',
  value: string,
  has: (key: string) => boolean,
  number = 1,
) {
  const s = field === 'head' ? names[value] : (whole[value] ?? value)
  return s && [number, 1, 2, 4, 3].map((n) => s + n).find(has)
}
/** 「比一比」读哪几个：优先用当前声调，再找共同的声调。没有相似音时读四声。 */
export function comparison(sounds: string[], key: string, has: (key: string) => boolean) {
  if (sounds.length === 1) return [1, 2, 3, 4].map((n) => sounds[0] + n)
  const tones = [key.at(-1)!, '1', '2', '3', '4']
  const common = tones.find((n) => sounds.every((s) => has(s + n)))
  return sounds.map((s) => s + (common ?? tones.find((n) => has(s + n)) ?? key.at(-1)))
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
