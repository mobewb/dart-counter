import { isTabletPortrait } from '../support/devices'
import { boxOf, expectInViewport, expectNoPageScroll, expectStacked } from '../support/geometry'
import { matchScreen, startCricket, startMatch } from '../support/match'
import { saveScreenshot } from '../support/screenshot'
import { expect, test } from '../support/test'

// The tablet portrait Cricket match screen: the score table takes the full width, the turn below it.
test.skip(({ device }) => !isTabletPortrait(device), 'tablet portrait')

/** Bigger than the phone's board, which is capped at 440px. */
const MIN_BOARD_SIZE = 440

for (const [mode, start] of [
  ['Cricket', startCricket],
  ['Crazy Cricket', (page) => startMatch(page, 'Crazy Cricket', { players: 8 })],
] as const satisfies [string, typeof startCricket][]) {
  test(`${mode}: the 8-side scoreboard spans the width above the turn and a large dartboard, with no page scroll`, async ({ page }, testInfo) => {
    await start(page)
    const screen = matchScreen(page)

    await expectStacked(screen.topbar, screen.scoreboard)
    await expectStacked(screen.scoreboard, screen.turn)
    await expectStacked(screen.turn, screen.input)
    const [scoreboard, turn, input] = [await boxOf(screen.scoreboard), await boxOf(screen.turn), await boxOf(screen.input)]
    expect(scoreboard.width, 'the scoreboard is narrower than the screen').toBeGreaterThanOrEqual(input.width - 1)
    expect(turn.width, 'the turn is narrower than the screen').toBeGreaterThanOrEqual(input.width - 1)
    await expectNoPageScroll(page)
    await expectInViewport(screen.board)
    await expectInViewport(screen.miss)
    expect((await boxOf(screen.board)).width, 'the dartboard is too small').toBeGreaterThanOrEqual(MIN_BOARD_SIZE)
    await saveScreenshot(page, testInfo, mode.toLowerCase().replace(' ', '-'))
  })
}
