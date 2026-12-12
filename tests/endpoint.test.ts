import { expect, it } from 'vitest'
import { Endpoint } from '../src/asr/endpoint'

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
  expect(mic.update(0).done).toBe(true)
})

it('孤立的一次轻碰不算开口', () => {
  const mic = new Endpoint()
  mic.update(0.2)
  for (let i = 0; i < 20; i++) mic.update(0)
  expect(mic.heard).toBe(false)
})
