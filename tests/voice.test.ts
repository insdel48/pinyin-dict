import { execFileSync } from 'node:child_process'
import { expect, it } from 'vitest'
import { wordKey } from '../src/data/keys'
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
print(json.dumps(list(jobs(json.load(open('tests/fixtures/dict.json'))))))
`,
      ],
      { encoding: 'utf8' },
    ),
  )
  expect(filenames).toEqual([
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
from tools.voice.make import accepted,jobs
for word,py,heard in [('爸爸','bà ba','爸爸。'),('一百','yī bǎi','一百。'),('一百','yī bǎi','亿百'),('不对','bù duì','不对。'),('不对','bú duì','布对。'),('师父','shī fu','师傅。'),('东西','dōng xi','东西。'),('得意','dé yì','得意'),('得意','dé yì','德艺'),('长大','zhǎng dà','长大')]:
    assert accepted(word,py,heard), heard
for heard in ['一拜。','一排','一摆弄','一板']:
    assert not accepted('一百','yī bǎi',heard), heard
assert not jobs({'entries':{'啊|a1':{'e':'叫声','w':[['啊','ā']]}}})
`,
  ])
})

it('字义和词义按字典顺序取音，改原文、注音或符号都会使校验失效',()=>{
  execFileSync('python3',['-B','-c',`
from tools.tts.data import DATA,rows,digest,synced,prepare
records=rows()
data=(DATA/'speech.bin').read_bytes()
assert synced()
for col in range(3):
    changed=list(records)
    row=list(changed[-1])
    row[col]+='x'
    changed[-1]=row
    assert digest(changed,data[32:])!=data[:32]
assert digest(records,data[32:-1])!=data[:32]
pos=32
for record in records:
    size=data[pos]
    chunk=data[pos+1:pos+size+1]
    assert len(chunk)==size and sum(x>=34 for x in chunk)==sum(c.isalpha() for c in record[1])
    if '囤松果' in record[1]:
        assert 'tun2 song1 guo3' in prepare(record)
        assert bytes([18,34+(64-34)*5+1,33,34+(57-34)*5,21,34+(49-34)*5+2]) in bytes(x for x in chunk if x>=13)
    pos+=size+1
assert pos==len(data)
`])
})
