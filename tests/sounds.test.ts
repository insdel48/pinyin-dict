import { readdirSync } from 'node:fs'
import { expect, it } from 'vitest'
import { comparison, letterSound } from '../src/data/sounds'
import { spelling } from '../src/asr/decode'
const files = new Set(readdirSync('public/audio/syl').map((f) => f.replace('.mp3', '')))
const has = (k: string) => files.has(k)
it('声母韵母单独点都有声音', () => {
  for (const h of 'b p m f d t n l g k h j q x zh ch sh r z c s y w'.split(' ')) expect(letterSound('head', h, has), h).toBeTruthy()
  const finals =
    'a o e i u v ai ei ui ao ou iu ie ve er an en in un vn ang eng ing ong ia iao ian iang iong ua uo uai uan uang van'
  const silent = finals.split(' ').filter((f) => !letterSound('final', f, has))
  // ong 自己不成音节，没有真人录音。
  expect(silent).toEqual(['ong'])
})
it('比一比总能比出两个音', () => {
  expect(comparison(['shi', 'si'], 'shi2', has)).toEqual(['shi1', 'si1'])
  expect(comparison(['shi', 'si'], 'shi4', has)).toEqual(['shi4', 'si4'])
  expect(comparison(['ma'], 'ma3', has)).toEqual(['ma1', 'ma2', 'ma3', 'ma4'])
})
it.each([
  ['ge1 wu1 a1 gua1', 1],
  ['xi1 yi1 ang1 xiang1', 1],
  ['ji1 yu1 an1 juan1', 1],
  ['ge1 wu1 a1 gang1', 4],
  ['shi1 yi1 shi1', 1],
])('拼读 %s', (seq, n) => expect(spelling(seq.split(' '))).toHaveLength(n))
