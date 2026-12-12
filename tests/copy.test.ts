import { expect, it } from 'vitest'
import { tip } from '../src/copy'

it.each([
  ['z c s', '平舌音', '舌尖伸平，靠近上门牙后面'],
  ['zh ch sh', '翘舌音', '舌尖往上翘，靠近上牙龈后面'],
  ['-n', '前鼻音', '最后舌尖顶住上牙龈，气从鼻子走'],
  ['ng', '后鼻音', '舌尖放低，舌头后面抬起，气从鼻子走'],
  ['n', '鼻音 n', '舌尖顶住上牙龈，气从鼻子走'],
  ['l', '边音 l', '舌尖顶住上牙龈，气从舌头两边走'],
  ['f', '声母 f', '上门牙轻轻碰下嘴唇'],
  ['h', '声母 h', '舌头后面抬起，气从喉咙擦出来'],
])('%s 的口腔图标签和说明', (sounds, label, description) => {
  for (const sound of sounds.split(' ')) {
    expect(tip(sound).slice(0, 2)).toEqual([label, description])
    expect(tip(sound)[2].split(' ')).toHaveLength(description.length)
  }
})
