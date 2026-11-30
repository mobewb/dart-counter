import { expectInViewport, expectNoHorizontalOverflow, expectSideBySide, expectStacked } from '../support/geometry'
import { matchScreen, startKiller } from '../support/match'
import { saveScreenshot } from '../support/screenshot'
import { test } from '../support/test'

// Regression: the phone keeps today's Killer match screen.
test.skip(({ device }) => device.kind !== 'phone', 'phone regression')

test.beforeEach(async ({ page }) => {
  await startKiller(page, { players: 4 })
})

test.describe('in portrait', () => {
  test.skip(({ device }) => device.orientation !== 'portrait')

  test('the orbit spans the screen width, above the turn and the dartboard', async ({ page }, testInfo) => {
    const screen = matchScreen(page)

    await expectStacked(screen.scoreboard, screen.turn)
    await expectStacked(screen.turn, screen.input)
    await expectInViewport(screen.scoreboard)
    await expectNoHorizontalOverflow(page)
    await screen.board.scrollIntoViewIfNeeded()
    await expectInViewport(screen.board)
    await saveScreenshot(page, testInfo, 'killer')
  })
})

test.describe('in landscape', () => {
  test.skip(({ device }) => device.orientation !== 'landscape')

  test('the orbit and the turn sit beside the dartboard, which is in view', async ({ page }, testInfo) => {
    const screen = matchScreen(page)

    await expectSideBySide(screen.scoreboard, screen.input)
    await expectSideBySide(screen.turn, screen.input)
    await expectInViewport(screen.board)
    await expectNoHorizontalOverflow(page)
    await saveScreenshot(page, testInfo, 'killer')
  })
})
