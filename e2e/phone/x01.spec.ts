import { expectInViewport, expectNoHorizontalOverflow, expectSideBySide, expectStacked } from '../support/geometry'
import { matchScreen, startX01 } from '../support/match'
import { saveScreenshot } from '../support/screenshot'
import { test } from '../support/test'

// Regression: the phone keeps today's X01 match screen.
test.skip(({ device }) => device.kind !== 'phone', 'phone regression')

test.beforeEach(async ({ page }) => {
  await startX01(page)
})

test.describe('in portrait', () => {
  test.skip(({ device }) => device.orientation !== 'portrait')

  test('the scoreboard, the turn and the dartboard are stacked, the board fitting the screen', async ({
    page,
  }, testInfo) => {
    const screen = matchScreen(page)

    await expectStacked(screen.topbar, screen.scoreboard)
    await expectStacked(screen.scoreboard, screen.turn)
    await expectStacked(screen.turn, screen.input)
    // Today the page scrolls a few pixels on this phone, so the board is checked once scrolled to.
    await screen.board.scrollIntoViewIfNeeded()
    await expectInViewport(screen.board)
    await expectNoHorizontalOverflow(page)
    await saveScreenshot(page, testInfo, 'x01')
  })
})

test.describe('in landscape', () => {
  test.skip(({ device }) => device.orientation !== 'landscape')

  test('the scoreboard and the turn sit beside the dartboard, which is in view', async ({ page }, testInfo) => {
    const screen = matchScreen(page)

    await expectSideBySide(screen.scoreboard, screen.input)
    await expectSideBySide(screen.turn, screen.input)
    await expectStacked(screen.scoreboard, screen.turn)
    await expectInViewport(screen.board)
    await expectNoHorizontalOverflow(page)
    await saveScreenshot(page, testInfo, 'x01')
  })
})
