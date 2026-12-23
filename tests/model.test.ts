import { readFileSync as read } from 'node:fs'
import { expect, it } from 'vitest'
import { configure, createModel } from '../src/asr/model'
import { lexicon, units } from '../src/asr/decode'
import keys from '../src/asr/keys.json'
const tokens = read('node_modules/.cache/model/tokens.txt', 'utf8')
it('所有音节都能按模型词表编码', () => {
  expect([...lexicon(tokens, new Map()).keys()]).toEqual(keys)
  expect(
    ['ai4', 'yi1', 'wu3', 'lv4', 'nve4', 'liu2', 'shui3', 'lun2', 'ju1', 'qu4', 'xu3'].map(units),
  ).toEqual([
    ['ài'],
    ['y', 'ī'],
    ['w', 'ǔ'],
    ['l', 'ǜ'],
    ['n', 'üè'],
    ['l', 'iú'],
    ['sh', 'uǐ'],
    ['l', 'ún'],
    ['j', 'ū'],
    ['q', 'ù'],
    ['x', 'ǔ'],
  ])
})
it('真人录音通过流式模型', async () => {
  configure()
  const stream = await createModel(
    [...['encoder', 'decoder', 'joiner'].map((n) => 'node_modules/.cache/model/' + n), 'src/asr/syllable'].map(
      (n) => new Uint8Array(read(n + '.onnx')),
    ),
    tokens,
    new Map(),
  )
  for (const file of ['shi1', 'xing1', 'chen-shi1']) {
    const key = file.replace('chen-', '')
    const wav = read('tests/fixtures/' + file + '.wav'),
      pcm = new Int16Array(wav.buffer, wav.byteOffset + wav.indexOf('data') + 8)
    const s = stream()
    for (let i = 0; i < pcm.length; i += 640)
      await s.push(Float32Array.from(pcm.subarray(i, i + 640), (x) => x / 32768))
    await s.push(new Float32Array(), true)
    const r = await s.result()
    if (!('syllables' in r)) throw Error('没有识别出声音')
    expect(r.syllables).toEqual([key])
    expect(r.candidates.length).toBeGreaterThanOrEqual(4)
    expect(r.candidates.reduce((sum, c) => sum + c.p, 0)).toBeCloseTo(1)
  }
}, 30000)
