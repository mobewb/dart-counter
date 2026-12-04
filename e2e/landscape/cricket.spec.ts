import { isTabletLandscape } from '../support/devices'
import { expectInViewport, expectNoPageScroll, expectSideBySide, expectStacked } from '../support/geometry'
import { matchScreen, startCricket } from '../support/match'
import { saveScreenshot } from '../support/screenshot'
import { expect, test } from '../support/test'

// The shared landscape layout: tablets held sideways (the phone is covered by its regression tests).
test.skip(({ device }) => !isTabletLandscape(device), 'tablet landscape layout')

test.beforeEach(async ({ page }) => {
  await startCricket(page)
})

test('the 8-side scoreboard scrolls on its own, the turn and the dartboard staying in view', async ({
  page,
}, testInfo) => {
  const screen = matchScreen(page)

  await expectSideBySide(screen.scoreboard, screen.input)
  await expectSideBySide(screen.turn, screen.input)
  await expectStacked(screen.scoreboard, screen.turn)
  await expectNoPageScroll(page)
  await expectInViewport(screen.scoreboard)
  await expectInViewport(screen.board)
  await saveScreenshot(page, testInfo, 'cricket-8-sides')

  // The last target row (the bull) can be reached by scrolling the scoreboard; the page stays put.
  const bullRow = screen.scoreboard.getByText('B', { exact: true }).last()
  await screen.scoreboard.hover()
  await page.mouse.wheel(0, 2000)
  // Wheel scrolling settles asynchronously.
  await expect(() => expectInViewport(bullRow)).toPass()
  await expectInViewport(screen.turn)
  await expectInViewport(screen.board)
  await expectNoPageScroll(page)
  await saveScreenshot(page, testInfo, 'cricket-8-sides-scrolled')
})
