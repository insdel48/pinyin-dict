export const copy = {
  title: '拼音小字典',
  home: '回首页',
  spell: '自己拼',
  mic: '读拼音',
  prompt: '点一下，读拼音',
  listening: '我在听',
  again: '再读一次',
  compare: '比一比',
  close: '关闭',
  retry: '再试一次',
  permission: '请在网站设置里允许使用麦克风',
  error: '麦克风没打开，再试一次',
  offline: '离线可用',
  disconnected: '已断网',
  preparing: '正在准备…',
  download: '下载语音包',
  failed: '下载没完成，点麦克风重试',
  initial: '声母',
  final: '韵母',
  empty: '零声母',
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
  z: ['平舌音', '舌尖伸平，靠近上门牙'],
  zh: ['翘舌音', '舌尖翘起来，别碰到牙'],
  '-n': ['前鼻音', '舌尖顶上牙龈，气从鼻子走'],
  ng: ['后鼻音', '舌尖放低，舌头后面抬起来'],
  n: ['鼻音 n', '舌尖顶上牙龈，气从鼻子走'],
  l: ['边音 l', '舌尖顶上牙龈，气从两边走'],
  f: ['唇齿音 f', '上门牙轻轻碰下嘴唇'],
  h: ['舌根音 h', '舌根抬起来，气从喉咙擦出来'],
}
export function tip(k: string) {
  return tips[k === 's' || k === 'c' ? 'z' : k === 'sh' || k === 'ch' ? 'zh' : k]
}
