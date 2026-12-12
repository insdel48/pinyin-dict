import { expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { Search, lexicon, spelling, uncertain } from '../src/asr/decode'
import { wordIndex, fromTone, tone, type Dict } from '../src/data/keys'
import { similar } from '../src/data/sounds'
import keys from '../src/asr/keys.json'
const dict: Dict = JSON.parse(readFileSync('tests/fixtures/dict.json', 'utf8'))
const index = wordIndex(dict)
const lex = lexicon(readFileSync('node_modules/.cache/model/tokens.txt', 'utf8'), index)
function decode(seq: string[]) {
  const search = new Search(lex, index)
  for (const id of seq.flatMap((k) => lex.get(k)!)) {
    const row = new Float64Array(263).fill(-Infinity)
    row[id] = Math.log(0.99)
    row[0] = Math.log(0.01)
    search.step(() => row)
  }
  return search.result()
}
it('前向得分相加后，最可能的音节可以不同于单条最优路径', () => {
  const s = new Search(
    new Map([
      ['a1', [1]],
      ['e1', [2]],
    ]),
    new Map(),
  )
  // a: .24 + .24 = .48, e: .40 + 0 = .40
  s.step(() => [0.36, 0.24, 0.4].map(Math.log))
  s.step((h) => (h[1] === 0 ? [1 / 3, 2 / 3, 0].map(Math.log) : [0, -Infinity, -Infinity]))
  expect(s.result()).toEqual({
    syllables: ['a1'],
    words: [],
    candidates: [
      { key: 'a1', p: expect.closeTo(0.48 / 0.88) },
      { key: 'e1', p: expect.closeTo(0.4 / 0.88) },
    ],
  })
})
it.each([
  ['shi1 zi5', '狮子'],
  ['lao3 shi1', '老师'],
  ['xing1 xing1', '星星'],
])('识别词语 %s', (seq, word) => {
  expect(decode(seq.split(' '))).toMatchObject({ syllables: seq.split(' '), words: [word] })
})
it.each(['shi1 yi1 shi1', 'xi1 ying1 xing1', 'bo1 an1 ban1'])('收拢拼读 %s', (seq) => {
  const s = seq.split(' ')
  expect(decode(s)).toMatchObject({ syllables: [s[2]] })
})
it('不收拢普通三音节词语', () => {
  expect(spelling(['xi1', 'yang2', 'hong2'])).toHaveLength(3)
  expect(decode(['xi1', 'yang2', 'hong2'])).toMatchObject({ syllables: ['xi1', 'yang2', 'hong2'] })
})
it('全空白和低置信度分开处理', () => {
  expect(decode([])).toEqual({ silent: true })
  expect(
    uncertain([
      { key: 'si1', p: 0.51 },
      { key: 'shi1', p: 0.49 },
    ]),
  ).toBe(true)
})
it('拼音标调往返，字库注音一致', () => {
  for (const key of keys) expect(fromTone(tone(key))).toBe(key)
  for (const [key, s] of Object.entries(dict.syllables)) expect(s.p).toBe(tone(key))
  for (const e of Object.values(dict.entries)) expect(e.ep.split(' ')).toHaveLength([...e.e].length)
})
it('相似音只列存在的组合', () => {
  const all = new Set([
    'shen',
    'sen',
    'sheng',
    'seng',
    'xing',
    'xin',
    'nan',
    'lan',
    'hu',
    'fu',
    'shi',
    'si',
    'zhang',
    'chang',
  ])
  expect(similar('shen1', all)).toEqual(['shen', 'sen', 'sheng', 'seng'])
  for (const [a, b] of [
    ['xing', 'xin'],
    ['nan', 'lan'],
    ['hu', 'fu'],
    ['shi', 'si'],
  ])
    expect(similar(a, all)).toEqual([a, b])
  expect(similar('zhang3', all)).toEqual(['zhang'])
})
