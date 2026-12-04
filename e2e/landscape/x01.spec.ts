import { isTabletLandscape } from '../support/devices'
import {
  boxOf,
  expectInViewport,
  expectNoPageScroll,
  expectSideBySide,
  expectStacked,
  viewportOf,
} from '../support/geometry'
import { matchScreen, startX01 } from '../support/match'
import { saveScreenshot } from '../support/screenshot'
import { expect, test } from '../support/test'

// The shared landscape layout: tablets held sideways (the phone is covered by its regression tests).
test.skip(({ device }) => !isTabletLandscape(device), 'tablet landscape layout')

test.beforeEach(async ({ page }) => {
  await startX01(page)
})

test('the scoreboard and the turn sit left of a full-height input, with no page scroll', async ({ page }, testInfo) => {
  const screen = matchScreen(page)
  const viewport = viewportOf(page)

  await expectStacked(screen.topbar, screen.scoreboard)
  await expectStacked(screen.scoreboard, screen.turn)
  await expectSideBySide(screen.scoreboard, screen.input)
  await expectSideBySide(screen.turn, screen.input)
  await expectNoPageScroll(page)
  await expectInViewport(screen.input)
  await expectInViewport(screen.board)

  // The input takes about half the width.
  const input = await boxOf(screen.input)
  expect(input.width / viewport.width, 'the input is not about half the width').toBeGreaterThanOrEqual(0.4)
  expect(input.width / viewport.width, 'the input is not about half the width').toBeLessThanOrEqual(0.6)
  // The board is bounded by the height, and fills most of it.
  const board = await boxOf(screen.board)
  expect(board.height / viewport.height, 'the board is too small for the height').toBeGreaterThanOrEqual(0.6)
  await saveScreenshot(page, testInfo, 'x01')
})
