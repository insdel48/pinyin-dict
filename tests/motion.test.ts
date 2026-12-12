import { readFileSync, readdirSync } from 'node:fs'
import { expect, test } from 'vitest'

// 全站只用 style.css 开头那几档时长和曲线。别处自己写的，在这里拦下。
const css = readFileSync('src/style.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
const root = css.slice(css.indexOf(':root'), css.indexOf('@media'))
const rest = css.replace(root, '')

test('样式里的动效只用统一的时长和曲线', () => {
  expect(rest.match(/(?<![\w-])\d*\.?\d+m?s(?![\w-])/g) ?? []).toEqual([])
  expect(rest.match(/cubic-bezier|linear\(/g) ?? []).toEqual([])
  const eases = [...rest.matchAll(/(?:transition|animation)[^;]*\b(ease(?:-in)?(?:-out)?)\b/g)].map((m) => m[0])
  // 呼吸是来回循环的，用对称的快慢。
  expect(eases.filter((x) => !x.includes('breathe'))).toEqual([])
})
test('动画只动位置、大小、透明度和颜色，不引起重排', () => {
  const moved = [...rest.matchAll(/transition(?:-property)?:([^;]*);/g)].flatMap((m) =>
    m[1]
      .replace('!important', '')
      .split(',')
      .map((x) => x.trim().split(/\s+/)[0]),
  )
  const allowed =
    'scale translate transform opacity visibility background background-color color stroke box-shadow overlay display --progress'.split(' ')
  expect(moved.filter((x) => !allowed.includes(x))).toEqual([])
})
test('关键帧也一样，气流图的虚线除外', () => {
  const frames = [...rest.matchAll(/@keyframes[^{]*\{((?:[^{}]*\{[^{}]*\})*)/g)].map((m) => m[1])
  expect(frames.length).toBeGreaterThan(0)
  const moved = frames.flatMap((f) => [...f.matchAll(/([\w-]+)\s*:/g)].map((m) => m[1]))
  expect(
    moved.filter((x) => !['scale', 'translate', 'transform', 'rotate', 'opacity', 'stroke-dashoffset'].includes(x)),
  ).toEqual([])
})
test('脚本里的动画都走 motion.ts', () => {
  for (const f of readdirSync('src').filter((f) => f.endsWith('.ts') && f !== 'motion.ts'))
    expect(readFileSync('src/' + f, 'utf8'), f).not.toMatch(/\.animate\(|\.style\.(transition|animation)/)
})
test('悬停样子只给鼠标', () => {
  const outside = css.replace(/@media \(hover: hover\) \{[\s\S]*?\n\}/g, '')
  expect(outside).not.toContain(':hover')
})
