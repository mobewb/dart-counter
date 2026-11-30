import { expectInViewport, expectNoHorizontalOverflow, expectSideBySide, expectStacked } from '../support/geometry'
import { matchScreen, startCricket } from '../support/match'
import { saveScreenshot } from '../support/screenshot'
import { expect, test } from '../support/test'

// Regression: the phone keeps today's Cricket match screen, with 8 sides.
test.skip(({ device }) => device.kind !== 'phone', 'phone regression')

test.beforeEach(async ({ page }) => {
  await startCricket(page)
})

test.describe('in portrait', () => {
  test.skip(({ device }) => device.orientation !== 'portrait')

  test('the 8-side scoreboard fits the screen width, above the turn and the dartboard', async ({ page }, testInfo) => {
    const screen = matchScreen(page)

    await expectStacked(screen.scoreboard, screen.turn)
    await expectStacked(screen.turn, screen.input)
    // The scoreboard scrolls sideways on its own; the page does not.
    await expectInViewport(screen.scoreboard)
    await expectNoHorizontalOverflow(page)
    await screen.board.scrollIntoViewIfNeeded()
    await expectInViewport(screen.board)
    await saveScreenshot(page, testInfo, 'cricket-8-sides')
  })
})

test.describe('in landscape', () => {
  test.skip(({ device }) => device.orientation !== 'landscape')

  test('the dartboard stays in view beside the 8-side scoreboard, even scrolled down', async ({ page }, testInfo) => {
    const screen = matchScreen(page)

    await expectSideBySide(screen.scoreboard, screen.input)
    await expectInViewport(screen.board)
    await expectNoHorizontalOverflow(page)

    // Today the page scrolls in landscape: the input sticks while the scoreboard scrolls away.
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0)
    await expectInViewport(screen.board)
    await saveScreenshot(page, testInfo, 'cricket-8-sides')
  })
})
