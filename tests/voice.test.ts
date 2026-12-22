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
    Object.entries(dict.entries).map(([id, entry]) => {
      const [c, k] = id.split('|')
      return expKey(c, k, entry.e)
    }),
  )
  expect(filenames.word).toEqual([
    ...new Set(
      Object.values(dict.entries).flatMap((e) =>
        e.w.filter(([w]) => w.length > 1).map(([w, p]) => wordKey(w, p)),
      ),
    ),
  ])
})
it('容许轻声、变调、同音字和多音字，拒绝不同声韵和普通错调', () => {
  execFileSync('python3', [
    '-B',
    '-c',
    `
from tools.voice.make import accepted,jobs,exp_key
for word,py,heard in [('爸爸','bà ba','爸爸。'),('一百','yī bǎi','一百。'),('一百','yī bǎi','亿百'),('不对','bù duì','不对。'),('不对','bú duì','布对。'),('师父','shī fu','师傅。'),('东西','dōng xi','东西。'),('得意','dé yì','得意'),('得意','dé yì','德艺'),('长大','zhǎng dà','长大')]:
    assert accepted(word,py,heard), heard
for heard in ['一拜。','一排','一摆弄','一板']:
    assert not accepted('一百','yī bǎi',heard), heard
assert not jobs({'entries':{'啊|a1':{'e':'叫声','w':[['啊','ā']]}}})['word']
text = '在学校里教我们读书写字的人。'
assert list(jobs({'entries':{}}, {'老师|lǎo shī':[text,'']})['exp']) == ['${expKey('老师', 'lǎo-shī', '在学校里教我们读书写字的人。')}']
assert exp_key('字','zi4','写字') != exp_key('字','zi4','汉字')
`,
  ])
})
