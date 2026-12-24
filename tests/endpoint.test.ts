import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { Endpoint, PAUSE } from '../src/asr/endpoint'

const run = (mic: Endpoint, levels: number[]) => levels.findIndex((x) => mic.update(x).done)
const quiet = PAUSE / 40

it('说完停半秒就结束，不用再点', () => {
  expect(PAUSE).toBeGreaterThanOrEqual(450)
  expect(PAUSE).toBeLessThanOrEqual(600)
  const mic = new Endpoint()
  expect(run(mic, [...Array(10).fill(0), ...Array(15).fill(0.1)])).toBe(-1)
  expect(run(mic, Array(60).fill(0))).toBe(quiet - 1)
})
it('读词语、拼读中间停得短，不会被打断', () => {
  const mic = new Endpoint()
  const word = [...Array(8).fill(0.1), ...Array(quiet - 2).fill(0.002)]
  expect(run(mic, [...word, ...word, ...Array(40).fill(0.1), ...Array(12).fill(0.03)])).toBe(-1)
})
it('孤立的一次轻碰不算开口；不是读音的动静过后重新等', () => {
  const mic = new Endpoint()
  mic.update(0.8)
  run(mic, Array(20).fill(0))
  expect(mic.heard).toBe(false)
  mic.update(0.1)
  mic.update(0.1)
  expect(run(mic, Array(30).fill(0))).toBe(quiet - 1)
  // 短音可能还没认完，头几次先别重来。
  mic.again()
  expect(mic.update(0).done).toBe(true)
  for (let i = 0; i < 9; i++) mic.again()
  expect(run(mic, Array(30).fill(0))).toBe(-1)
})
it('一直没人开口，六秒半后结束', () => {
  expect(run(new Endpoint(), Array(200).fill(0.001))).toBe(162)
})
it.each([0, 0.004, 0.012, 0.02])('真人读完，四周有响声 %s 时也自动结束', (noise) => {
  for (const file of ['shi1', 'xing1', 'chen-shi1']) {
    const wav = readFileSync('tests/fixtures/' + file + '.wav')
    const pcm = Float32Array.from(new Int16Array(wav.buffer, wav.byteOffset + wav.indexOf('data') + 8), (x) => x / 32768)
    const top = pcm.reduce((a, b) => Math.max(a, Math.abs(b)), 0)
    const levels: number[] = []
    let seed = 1,
      last = 0
    // 安静环境下开口，读完以后手机把环境声放大：最难判断的一种。
    for (let i = 0; i < 100; i++) {
      let sum = 0
      for (let j = i * 640; j < (i + 1) * 640; j++) {
        seed = (seed * 16807) % 2147483647
        const x = ((pcm[j] ?? 0) / top) * 0.5
        sum += (x + (i > 12 ? (seed / 1073741824 - 1) * noise * 1.73 : 0)) ** 2
        if (Math.abs(x) > 0.1) last = i
      }
      levels.push(Math.sqrt(sum / 640))
    }
    const end = run(new Endpoint(), levels)
    expect(end - last, file).toBeGreaterThanOrEqual(quiet - 1)
    expect(end - last, file).toBeLessThanOrEqual(quiet + 8)
  }
})
