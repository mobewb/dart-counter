import { expectInViewport, expectNoPageScroll, expectSideBySide, expectStacked } from '../support/geometry'
import { matchScreen, startKiller } from '../support/match'
import { saveScreenshot } from '../support/screenshot'
import { test } from '../support/test'

// The shared landscape layout: tablets held sideways (the phone is covered by its regression tests).
test.skip(({ device }) => device.kind !== 'tablet' || device.orientation !== 'landscape', 'tablet landscape layout')

test.beforeEach(async ({ page }) => {
  await startKiller(page, { players: 4 })
})

test('the orbit and the turn sit left of the dartboard, with no page scroll', async ({ page }, testInfo) => {
  const screen = matchScreen(page)

  await expectStacked(screen.scoreboard, screen.turn)
  await expectSideBySide(screen.scoreboard, screen.input)
  await expectSideBySide(screen.turn, screen.input)
  await expectNoPageScroll(page)
  await expectInViewport(screen.scoreboard)
  await expectInViewport(screen.turn)
  await expectInViewport(screen.board)
  await saveScreenshot(page, testInfo, 'killer')
})
