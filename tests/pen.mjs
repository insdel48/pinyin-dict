import assert from 'node:assert/strict'
export const ten = [
  [
    [16, 44],
    [85, 44],
  ],
  [
    [50, 10],
    [50, 88],
  ],
]
export const big = [
  [
    [18, 41],
    [81, 38],
  ],
  [
    [48, 10],
    [47, 40],
    [41, 61],
    [30, 75],
    [13, 87],
  ],
  [
    [48, 45],
    [63, 68],
    [86, 86],
  ],
]
export const lion = [
  [
    [35, 10],
    [27, 25],
    [13, 38],
  ],
  [
    [14, 16],
    [26, 29],
    [31, 43],
    [31, 65],
    [26, 83],
    [17, 77],
  ],
  [
    [29, 43],
    [20, 59],
    [8, 71],
  ],
  [
    [40, 31],
    [40, 60],
  ],
  [
    [51, 20],
    [50, 52],
    [46, 68],
    [38, 82],
  ],
  [
    [58, 24],
    [89, 20],
  ],
  [
    [60, 40],
    [60, 65],
  ],
  [
    [60, 40],
    [86, 37],
    [86, 62],
    [80, 58],
  ],
  [
    [73, 23],
    [74, 90],
  ],
]
export const scribble = [
  [
    [12, 14],
    [86, 27],
    [10, 53],
    [88, 71],
    [21, 89],
    [72, 11],
    [83, 84],
    [21, 38],
    [79, 29],
    [28, 82],
  ],
]
export async function draw(page, lines) {
  const box = await page.locator('body > main .pad').boundingBox()
  for (const line of lines) {
    for (const [i, [x, y]] of line.entries()) {
      await page.mouse.move(box.x + (x * box.width) / 100, box.y + (y * box.height) / 100)
      if (!i) await page.mouse.down()
    }
    await page.mouse.up()
  }
}
export async function first(page, letter) {
  await page.waitForSelector('body > main .matches button:first-child[data-letter="' + letter + '"]', {
    timeout: 4000,
  })
  assert((await page.locator('body > main .matches button').count()) <= 8)
}
// 过渡会被新的过渡顶掉，不能等某一个结束，要等全都停下。
export const still = (page) =>
  page.waitForFunction(() =>
    document
      .getAnimations()
      .every((a) => a.effect.getComputedTiming().endTime === Infinity || a.playState === 'finished'),
  )
