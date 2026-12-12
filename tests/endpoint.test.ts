import { expect, it } from 'vitest'
import { Endpoint, needsPause } from '../src/asr/endpoint'

it('保留长元音的轻尾音和音节间的短暂停顿', () => {
  const mic = new Endpoint()
  for (const level of [
    ...Array(10).fill(0),
    ...Array(40).fill(0.1),
    ...Array(12).fill(0.03),
    ...Array(6).fill(0),
    0.04,
    0.06,
    ...Array(7).fill(0),
  ])
    expect(mic.update(level).done).toBe(false)
  mic.preview(mic.revision, ['shi1'])
  for (let i = 0; i < 3; i++) expect(mic.update(0).done).toBe(false)
  expect(mic.update(0).done).toBe(true)
})

it('孤立的一次轻碰不算开口', () => {
  const mic = new Endpoint()
  mic.update(0.2)
  for (let i = 0; i < 20; i++) mic.update(0)
  expect(mic.heard).toBe(false)
})
it('短声母、单韵母和拼读前半截等到 920 ms，后续发声让旧结果失效', () => {
  expect(needsPause(['a1'], 240)).toBe(true)
  expect(needsPause(['shi1'], 600)).toBe(false)
  expect(needsPause(['shi1', 'yi1'], 850)).toBe(true)
  expect(needsPause(['xi1', 'ying1'], 870)).toBe(true)
  expect(needsPause(['lao3', 'shi1'], 870)).toBe(false)
  expect(needsPause(['shi1', 'yi1', 'shi1'], 1200)).toBe(false)
  const mic = new Endpoint()
  mic.update(0.1)
  mic.update(0.1)
  const prev = mic.revision
  mic.update(0.1)
  expect(mic.preview(prev, ['xing1'])).toBe(false)
  mic.preview(mic.revision, ['shi1'])
  for (let i = 1; i <= 23; i++) {
    const { peek, done } = mic.update(0)
    expect(peek).toBe(i === 7)
    expect(done).toBe(i === 23)
  }
})
