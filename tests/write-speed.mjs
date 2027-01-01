// 在被限速的页面里直接执行生产版 Worker 的同一段计算，避免浏览器只限速主线程。
import { chromium } from 'playwright'
import { readFileSync, readdirSync } from 'node:fs'
import { unpack } from '../src/recognize.ts'
const bytes = readFileSync('dist/data/strokes.bin')
const asset = readdirSync('dist/assets').find((name) => name.startsWith('write.worker-'))
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM })
try {
  const page = await browser.newPage()
  const session = await page.context().newCDPSession(page)
  await session.send('Emulation.setCPUThrottlingRate', { rate: 6 })
  await page.addScriptTag({ path: 'dist/assets/' + asset })
  const samples = unpack(bytes)
    .filter((x) => '一十大狮她花谢赢餐警藏麟'.includes(x.letter))
    .flatMap((x) => x.ink.map((_, i) => x.ink.slice(0, i + 1)))
  const times = await page.evaluate(
    ({ samples, data }) => {
      const results = []
      self.postMessage = (msg) => results.push(msg)
      self.onmessage({ data: Uint8Array.from(atob(data), (s) => s.charCodeAt(0)).buffer })
      const times = samples.map((ink, id) => {
        const start = performance.now()
        self.onmessage({ data: { ink, id } })
        return performance.now() - start
      })
      if (results.length !== times.length) throw Error('没有返回识别结果')
      return times
    },
    { samples, data: bytes.toString('base64') },
  )
  times.sort((a, b) => a - b)
  console.log(
    'Chromium 降速 6 倍，逐笔',
    times.length,
    '次，平均',
    times.reduce((a, b) => a + b) / times.length,
    'P95',
    times[Math.floor(times.length * 0.95)],
    '最长',
    times.at(-1),
    'ms',
  )
} finally {
  await browser.close()
}
