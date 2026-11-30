import { boxOf, expectInside, expectInViewport, expectNoHorizontalOverflow, expectSideBySide, expectStacked } from '../support/geometry'
import { matchScreen, startX01, useKeypad } from '../support/match'
import { saveScreenshot } from '../support/screenshot'
import { expect, test } from '../support/test'

// Regression: the phone keeps today's keypad.
test.skip(({ device }) => device.kind !== 'phone', 'phone regression')

/** Tall enough to tap without aiming: today's phone buttons are 40 to 42px. */
const MIN_BUTTON_HEIGHT = 40

test.beforeEach(async ({ page }) => {
  await startX01(page)
  await useKeypad(page)
})

test('the keypad replaces the dartboard, below the input switch, with every button big enough to tap', async ({ page }, testInfo) => {
  const screen = matchScreen(page)

  await expect(screen.board).toBeHidden()
  await expectStacked(screen.inputSwitch, screen.keypad)
  await expectInside(screen.keypad, screen.input)
  await screen.keypad.scrollIntoViewIfNeeded()
  await expectInViewport(screen.keypad)
  await expectNoHorizontalOverflow(page)

  const buttons = screen.keypad.getByRole('button')
  // 20 numbers, the outer bull, the bull and Miss.
  await expect(buttons).toHaveCount(23)
  for (const button of await buttons.all()) {
    expect((await boxOf(button)).height, `${await button.textContent()} is too short`).toBeGreaterThanOrEqual(MIN_BUTTON_HEIGHT)
  }
  await saveScreenshot(page, testInfo, 'keypad')
})

test('in landscape, the keypad sits beside the scoreboard', async ({ page, device }) => {
  test.skip(device.orientation !== 'landscape')
  const screen = matchScreen(page)

  await expectSideBySide(screen.scoreboard, screen.keypad)
})
