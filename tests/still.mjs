// 过渡会被新的过渡顶掉，不能等某一个结束，要等全都停下。
export const still = (page) =>
  page.waitForFunction(() =>
    document
      .getAnimations()
      .every((a) => a.effect.getComputedTiming().endTime === Infinity || a.playState === 'finished'),
  )
