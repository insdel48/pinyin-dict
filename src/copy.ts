export const copy = {
  title: '拼音小字典',
  home: '回首页',
  mic: '读拼音',
  write: '写一写',
  trace: '照着书上的字写',
  undo: '退一笔',
  clear: '重写',
  noMatch: '没找到，重写试试',
  prompt: '点一下，读拼音',
  listening: '我在听',
  unclear: '没听清，再读一次',
  again: '再读一次',
  compare: '比一比',
  tones: '四声连读',
  listenAgain: '再听一遍',
  done: '看完了',
  mine: '听自己',
  noWord: '没有这个词，点拼音看字',
  moreChars: '更多字',
  moreWords: '更多词',
  close: '关闭',
  retry: '再试一次',
  permission: '还没允许用麦克风，请大人在浏览器设置里打开',
  error: '麦克风暂时用不了',
  offline: '离线可用',
  disconnected: '已断网',
  preparing: '正在准备…',
  download: '正在准备声音',
  failed: '声音没准备好',
  initial: '声母',
  final: '韵母',
  empty: '无声母',
  tone: (n: number) => n + '声',
}
// 名称、要领、要领的注音
const tips: Record<string, [string, string, string]> = {
  z: [
    '平舌音',
    '舌尖伸平，靠近上门牙后面',
    'shé jiān shēn píng ， kào jìn shàng mén yá hòu miàn',
  ],
  zh: [
    '翘舌音',
    '舌尖往上翘，靠近上牙龈后面',
    'shé jiān wǎng shàng qiào ， kào jìn shàng yá yín hòu miàn',
  ],
  '-n': [
    '前鼻音',
    '最后舌尖顶住上牙龈，气从鼻子走',
    'zuì hòu shé jiān dǐng zhù shàng yá yín ， qì cóng bí zi zǒu',
  ],
  ng: [
    '后鼻音',
    '舌尖放低，舌头后面抬起，气从鼻子走',
    'shé jiān fàng dī ， shé tou hòu miàn tái qǐ ， qì cóng bí zi zǒu',
  ],
  n: [
    '鼻音 n',
    '舌尖顶住上牙龈，气从鼻子走',
    'shé jiān dǐng zhù shàng yá yín ， qì cóng bí zi zǒu',
  ],
  l: [
    '边音 l',
    '舌尖顶住上牙龈，气从舌头两边走',
    'shé jiān dǐng zhù shàng yá yín ， qì cóng shé tou liǎng biān zǒu',
  ],
  f: [
    '声母 f',
    '上门牙轻轻碰下嘴唇',
    'shàng mén yá qīng qīng pèng xià zuǐ chún',
  ],
  h: [
    '声母 h',
    '舌头后面抬起，气从喉咙擦出来',
    'shé tou hòu miàn tái qǐ ， qì cóng hóu lóng cā chū lái',
  ],
}
export function tip(k: string) {
  return tips[k === 's' || k === 'c' ? 'z' : k === 'sh' || k === 'ch' ? 'zh' : k]
}
