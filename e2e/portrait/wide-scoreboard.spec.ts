import { isTabletPortrait } from '../support/devices'
import { boxOf, expectInViewport, expectNoPageScroll, expectStacked, SLACK } from '../support/geometry'
import { matchScreen, startCricket, startKiller, startMatch } from '../support/match'
import { saveScreenshot } from '../support/screenshot'
import { expect, test } from '../support/test'

// The tablet portrait match screen of the wide-scoreboard modes (Cricket, Crazy Cricket, Killer):
// the scoreboard takes the full width, the turn below it.
test.skip(({ device }) => !isTabletPortrait(device), 'tablet portrait')

/** Bigger than the phone's board, which is capped at 440px. */
const MIN_BOARD_SIZE = 440

for (const [mode, start] of [
  ['Cricket', startCricket],
  ['Crazy Cricket', (page) => startMatch(page, 'Crazy Cricket', { players: 8 })],
  ['Killer', (page) => startKiller(page, { players: 4 })],
] as const satisfies [string, typeof startCricket][]) {
  test(`${mode}: the scoreboard spans the width above the turn and a large dartboard, with no page scroll`, async ({
    page,
  }, testInfo) => {
    await start(page)
    const screen = matchScreen(page)

    await expectStacked(screen.topbar, screen.scoreboard)
    await expectStacked(screen.scoreboard, screen.turn)
    await expectStacked(screen.turn, screen.input)
    const [scoreboard, turn, input] = await Promise.all([
      boxOf(screen.scoreboard),
      boxOf(screen.turn),
      boxOf(screen.input),
    ])
    expect(scoreboard.width, 'the scoreboard is narrower than the screen').toBeGreaterThanOrEqual(input.width - SLACK)
    expect(turn.width, 'the turn is narrower than the screen').toBeGreaterThanOrEqual(input.width - SLACK)
    await expectNoPageScroll(page)
    await expectInViewport(screen.board)
    await expectInViewport(screen.miss)
    expect((await boxOf(screen.board)).width, 'the dartboard is too small').toBeGreaterThanOrEqual(MIN_BOARD_SIZE)
    await saveScreenshot(page, testInfo, mode.toLowerCase().replace(' ', '-'))
  })
}
