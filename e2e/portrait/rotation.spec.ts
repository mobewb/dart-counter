import { isTabletPortrait } from '../support/devices'
import { expectNoHorizontalOverflow, expectNoPageScroll, expectSideBySide, expectStacked } from '../support/geometry'
import { matchScreen, startX01 } from '../support/match'
import { saveScreenshot } from '../support/screenshot'
import { expect, test } from '../support/test'

// Turning a tablet mid-match: the match goes on, the layout follows the orientation.
test.skip(({ device }) => !isTabletPortrait(device), 'tablet portrait')

test('rotating mid-match keeps the current match and switches the layout', async ({ page, device }, testInfo) => {
  await startX01(page)
  const screen = matchScreen(page)
  const undo = page.getByRole('button', { name: 'Undo' })
  await screen.miss.click()
  await expect(screen.turn).toContainText('Miss')
  await expectSideBySide(screen.scoreboard, screen.turn)

  const { width, height } = device.viewport
  await page.setViewportSize({ width: height, height: width })
  // Landscape: the turn goes back under the scoreboard; the thrower's dart is still there.
  await expectStacked(screen.scoreboard, screen.turn)
  await expect(screen.turn).toContainText('Miss')
  await expect(undo).toBeEnabled()
  await expectNoHorizontalOverflow(page)
  await saveScreenshot(page, testInfo, 'x01-turned-landscape')

  await page.setViewportSize({ width, height })
  await expectSideBySide(screen.scoreboard, screen.turn)
  await expect(screen.turn).toContainText('Miss')
  await expect(undo).toBeEnabled()
  await expectNoPageScroll(page)
  await saveScreenshot(page, testInfo, 'x01-turned-back')
})
