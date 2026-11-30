import { isTablet } from '../support/devices'
import { boxOf, expectCentredIn, expectInViewport, expectNoPageScroll } from '../support/geometry'
import { matchScreen, startX01, useKeypad } from '../support/match'
import { saveScreenshot } from '../support/screenshot'
import { expect, test } from '../support/test'

// The keypad on tablet layouts: capped in width, centred in its column, with tall buttons.
test.skip(({ device }) => !isTablet(device), 'tablet layouts')

/** "About 520px wide", with room for rounding. */
const MAX_KEYPAD_WIDTH = 530
/** "Buttons about 64px tall": easy to hit, not stretched. */
const MIN_BUTTON_HEIGHT = 60

test.beforeEach(async ({ page }) => {
  await startX01(page)
  await useKeypad(page)
})

test('the keypad is capped in width, centred in its column, with tall buttons, and the page does not scroll', async ({ page }, testInfo) => {
  const screen = matchScreen(page)

  expect((await boxOf(screen.keypad)).width, 'the keypad is stretched').toBeLessThanOrEqual(MAX_KEYPAD_WIDTH)
  await expectCentredIn(screen.keypad, screen.input)
  const buttons = screen.keypad.getByRole('button')
  // 20 numbers, the outer bull, the bull and Miss.
  await expect(buttons).toHaveCount(23)
  for (const button of await buttons.all()) {
    expect((await boxOf(button)).height, `${await button.textContent()} is too short`).toBeGreaterThanOrEqual(MIN_BUTTON_HEIGHT)
  }
  await expectInViewport(screen.keypad)
  await expectNoPageScroll(page)
  await saveScreenshot(page, testInfo, 'keypad')
})
