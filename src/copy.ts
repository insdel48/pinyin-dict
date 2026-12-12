export const copy = {
  title: '拼音小字典',
  home: '回首页',
  spell: '自己拼',
  mic: '读拼音',
  prompt: '点一下，读拼音',
  listening: '我在听',
  unclear: '没听清，再读一次',
  again: '再读一次',
  compare: '比一比',
  close: '关闭',
  retry: '再试一次',
  permission: '还没允许用麦克风，请大人在浏览器设置里打开',
  error: '麦克风暂时用不了',
  offline: '离线可用',
  disconnected: '已断网',
  preparing: '正在准备…',
  download: '正在下载语音包',
  failed: '下载没完成',
  initial: '声母',
  final: '韵母',
  empty: '无声母',
  tone: (n: number) => n + '声',
  examples: [
    [
      ['四', 'si4'],
      ['十', 'shi2'],
    ],
    [
      ['心', 'xin1'],
      ['星', 'xing1'],
    ],
    [
      ['南', 'nan2'],
      ['蓝', 'lan2'],
    ],
  ],
}
const tips: Record<string, [string, string]> = {
  z: ['平舌音', '舌尖伸平，靠近上门牙后面'],
  zh: ['翘舌音', '舌尖往上翘，靠近上牙龈后面'],
  '-n': ['前鼻音', '最后舌尖顶住上牙龈，气从鼻子走'],
  ng: ['后鼻音', '舌尖放低，舌头后面抬起，气从鼻子走'],
  n: ['鼻音 n', '舌尖顶住上牙龈，气从鼻子走'],
  l: ['边音 l', '舌尖顶住上牙龈，气从舌头两边走'],
  f: ['声母 f', '上门牙轻轻碰下嘴唇'],
  h: ['声母 h', '舌头后面抬起，气从喉咙擦出来'],
}
export function tip(k: string) {
  return tips[k === 's' || k === 'c' ? 'z' : k === 'sh' || k === 'ch' ? 'zh' : k]
}
