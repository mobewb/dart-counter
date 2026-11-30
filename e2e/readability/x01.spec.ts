import type { Browser, Page } from '@playwright/test'
import { isTablet, phonePortrait } from '../support/devices'
import { boxOf, expectInViewport, expectNoPageScroll } from '../support/geometry'
import { matchScreen, startX01 } from '../support/match'
import { saveScreenshot } from '../support/screenshot'
import { expect, test } from '../support/test'

// Readable from the oche: on tablet layouts the remaining score, the thrower and the dart slots grow about 1.5×.
test.skip(({ device }) => !isTablet(device), 'tablet layouts')

/** "About 1.5×" the phone's size, with room for rounding and fluid sizes. */
const MIN_GROWTH = 1.3

/**
 * How big the figures a player reads from afar are drawn: the height of the
 * thrower's remaining score, of the thrower's name, and of a dart slot holding
 * a dart. The first thrower misses one dart, so the first slot is filled.
 */
async function readableSizes(page: Page) {
  await startX01(page)
  const screen = matchScreen(page)
  await screen.miss.click()
  const remaining = screen.scoreboard.getByRole('region', { name: 'Player 1' }).getByText('501', { exact: true })
  const thrower = screen.turn.getByText('Player 1')
  const slot = screen.turn.getByText('Miss', { exact: true })
  return {
    remaining: (await boxOf(remaining)).height,
    thrower: (await boxOf(thrower)).height,
    slot: (await boxOf(slot)).height,
    shown: [remaining, thrower, slot],
  }
}

/** The same sizes on the phone in portrait: the reference. */
async function phoneSizes(browser: Browser, baseURL: string | undefined) {
  const context = await browser.newContext({
    baseURL, viewport: phonePortrait.viewport, isMobile: true, hasTouch: true,
    locale: 'en-US', reducedMotion: 'reduce', serviceWorkers: 'block',
  })
  try {
    return await readableSizes(await context.newPage())
  } finally {
    await context.close()
  }
}

test('the remaining score, the thrower and the dart slots are about 1.5× their phone size, all in view', async ({ page, browser, baseURL }, testInfo) => {
  const phone = await phoneSizes(browser, baseURL)
  const tablet = await readableSizes(page)

  expect(tablet.remaining, `the remaining score (${tablet.remaining}px) is not much larger than on the phone (${phone.remaining}px)`).toBeGreaterThanOrEqual(phone.remaining * MIN_GROWTH)
  expect(tablet.thrower, `the thrower (${tablet.thrower}px) is not much larger than on the phone (${phone.thrower}px)`).toBeGreaterThanOrEqual(phone.thrower * MIN_GROWTH)
  expect(tablet.slot, `the dart slot (${tablet.slot}px) is not much larger than on the phone (${phone.slot}px)`).toBeGreaterThanOrEqual(phone.slot * MIN_GROWTH)
  for (const figure of tablet.shown) await expectInViewport(figure)
  await expectNoPageScroll(page)
  await saveScreenshot(page, testInfo, 'x01')
})
