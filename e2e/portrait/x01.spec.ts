import { isTabletPortrait } from '../support/devices'
import { boxOf, expectInViewport, expectNoPageScroll, expectSideBySide, expectStacked } from '../support/geometry'
import { matchScreen, startX01, useKeypad } from '../support/match'
import { saveScreenshot } from '../support/screenshot'
import { expect, test } from '../support/test'

// The tablet portrait match screen: scoreboard and turn side by side, a large dartboard below.
test.skip(({ device }) => !isTabletPortrait(device), 'tablet portrait')

/** About 600px across: well over the phone's board, which is capped at 440px. */
const MIN_BOARD_SIZE = 560

test.beforeEach(async ({ page }) => {
  await startX01(page)
})

test('the scoreboard and the turn sit side by side above a large dartboard, with no page scroll', async ({
  page,
}, testInfo) => {
  const screen = matchScreen(page)

  await expectStacked(screen.topbar, screen.scoreboard)
  await expectSideBySide(screen.scoreboard, screen.turn)
  await expectStacked(screen.scoreboard, screen.input)
  await expectStacked(screen.turn, screen.input)
  await expectNoPageScroll(page)
  await expectInViewport(screen.board)
  await expectInViewport(screen.miss)
  expect((await boxOf(screen.board)).width, 'the dartboard is too small').toBeGreaterThanOrEqual(MIN_BOARD_SIZE)
  await saveScreenshot(page, testInfo, 'x01')
})

test('with the keypad, the match screen still fits without page scroll', async ({ page }, testInfo) => {
  const screen = matchScreen(page)
  await useKeypad(page)

  await expectStacked(screen.turn, screen.keypad)
  await expectNoPageScroll(page)
  await expectInViewport(screen.keypad)
  await saveScreenshot(page, testInfo, 'x01-keypad')
})
