import { expectNoHorizontalOverflow, expectStacked } from '../support/geometry'
import { matchScreen, startX01 } from '../support/match'
import { saveScreenshot } from '../support/screenshot'
import { test } from '../support/test'

// A landscape tablet about 800px wide: too narrow for two columns.
test.skip(({ device }) => device.kind !== 'small-tablet', 'small landscape tablet')

test('the match screen keeps the stacked layout: scoreboard, turn, then the dartboard', async ({ page }, testInfo) => {
  await startX01(page)
  const screen = matchScreen(page)

  await expectStacked(screen.topbar, screen.scoreboard)
  await expectStacked(screen.scoreboard, screen.turn)
  await expectStacked(screen.turn, screen.input)
  await expectNoHorizontalOverflow(page)
  await saveScreenshot(page, testInfo, 'x01')
})
