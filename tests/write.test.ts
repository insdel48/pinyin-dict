import { readFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { expect, test } from 'vitest'
import { recognizer, unpack } from '../src/recognize'
import type { Dict } from '../src/data/keys'

const bytes = readFileSync('public/data/strokes.bin')
const entries = unpack(bytes)
const search = recognizer(entries)

test('手写字表和默认读音跟随字典，压缩后不超过 500 KB', () => {
  const dict: Dict = JSON.parse(readFileSync('public/data/dict.json', 'utf8'))
  expect(entries.map((x) => x.letter)).toEqual(
    [...new Set(Object.keys(dict.entries).map((x) => x[0]))].sort(),
  )
  expect(
    entries.filter(
      (x) =>
        !dict.syllables[x.key]?.c.includes(x.letter) ||
        !x.ink.length ||
        x.ink.some((line) => line.length < 2),
    ),
  ).toEqual([])
  expect(gzipSync(bytes).length).toBeLessThanOrEqual(500000)
  expect(readFileSync('public/data/ARPHICPL.TXT', 'utf8')).toContain('ARPHIC PUBLIC LICENSE')
  for (const [letter, key] of Object.entries({
    长: 'chang2',
    行: 'xing2',
    乐: 'le4',
    的: 'di4',
    着: 'zhao2',
  }))
    expect(entries.find((x) => x.letter === letter)?.key).toBe(key)
})
test.each(['已己巳', '未末', '土士', '人入', '日曰', '大太犬', '旸', '旻', '玥', '珺', '璟'])(
  '%s 首选正确，同组在前八',
  (group) => {
    for (const c of group) {
      const result = search(entries.find((x) => x.letter === c)!.ink).map((x) => x.letter)
      expect(result.length).toBeLessThanOrEqual(8)
      expect(result[0]).toBe(c)
      expect(result).toEqual(expect.arrayContaining([...group]))
    }
  },
)
test('错序、断笔、连笔、偏小、没有字形', () => {
  const [a, b, c, ...rest] = entries.find((x) => x.letter === '狮')!.ink
  const lines = [...rest.reverse(), a.concat(b), c.slice(0, 2), c.slice(1)]
  expect(
    search(lines.map((line) => line.map(([x, y]) => [300 + x / 10, 100 + y / 12]))).map((x) => x.letter),
  ).toContain('狮')
  expect(search([])).toEqual([])
  expect(
    search([
      [
        [1, 1],
        [1, 1],
      ],
    ]),
  ).toEqual([])
})

test('替换全部字名不影响笔迹的排名', () => {
  const renamed = recognizer(entries.map((entry, index) => ({ ...entry, letter: String(index) })))
  for (const { ink } of entries.filter((entry) =>
    '已己巳未末土士人入日曰大太犬木本休体口回千干'.includes(entry.letter),
  )) {
    expect(search(ink).map((x) => x.letter)).toEqual(
      renamed(ink).map((x) => entries[Number(x.letter)].letter),
    )
  }
})
test('每笔反向、整字倒序，仍能认出原字', () => {
  for (const { letter, ink } of entries.filter((entry) => '十大小人入狮湖游林电'.includes(entry.letter))) {
    const reversed = ink.map((line) => line.slice().reverse()).reverse()
    expect(search(reversed)[0]?.letter).toBe(letter)
  }
})

test('横从右往左，竖从下往上，手写十的候选次序不变', () => {
  const forward: [number, number][][] = [
    [
      [16, 44],
      [85, 44],
    ],
    [
      [50, 10],
      [50, 88],
    ],
  ]
  const backward = forward.map((line) => line.slice().reverse())
  expect(search(backward)[0]?.letter).toBe('十')
  expect(search(backward)).toEqual(search(forward))
})
