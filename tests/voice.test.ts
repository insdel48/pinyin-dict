import { execFileSync } from 'node:child_process'
import { expect, it } from 'vitest'
import { wordKey, expKey } from '../src/data/keys'
import dict from './fixtures/dict.json'
it('配音脚本与界面生成完全一致的文件名', () => {
  const filenames = JSON.parse(
    execFileSync(
      'python3',
      [
        '-B',
        '-c',
        `
import json
from tools.voice.make import jobs
print(json.dumps({kind: list(items) for kind,items in jobs(json.load(open('tests/fixtures/dict.json'))).items()}))
`,
      ],
      { encoding: 'utf8' },
    ),
  )
  expect(filenames.exp).toEqual(
    Object.keys(dict.entries).map((id) => {
      const [c, k] = id.split('|')
      return expKey(c, k)
    }),
  )
  expect(filenames.word).toEqual([
    ...new Set(Object.values(dict.entries).flatMap((e) => e.w.map(([w, p]) => wordKey(w, p)))),
  ])
})
