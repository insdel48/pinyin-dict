import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
// 浏览器假麦克风循环放的「shī」。前面留足空白：机器忙时收音开得晚，不然开头的 sh 会被切掉。
const wav = readFileSync('tests/fixtures/shi1.wav')
const data = Buffer.concat([Buffer.alloc(32000 * 1.2), wav.subarray(wav.indexOf('data') + 8), Buffer.alloc(32000 * 1.5)])
// 原文件头里夹着一段说明，只取前 36 字节，自己接上 data 段。
const head = Buffer.concat([wav.subarray(0, 36), Buffer.from('data\0\0\0\0')])
head.writeUInt32LE(data.length + 36, 4)
head.writeUInt32LE(data.length, 40)
mkdirSync('node_modules/.cache', { recursive: true })
export const voice = resolve('node_modules/.cache/shi1-' + process.pid + '.wav')
writeFileSync(voice, Buffer.concat([head, data]))
