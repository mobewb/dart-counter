import type { Device } from '../support/devices'
import { boxOf, expectNoHorizontalOverflow, expectSideBySide, expectStacked } from '../support/geometry'
import { columnCount, modeTiles, openSetup, setupScreen } from '../support/screens'
import { saveScreenshot } from '../support/screenshot'
import { expect, test } from '../support/test'

/** Tablet layouts: tablets in portrait (700px wide and up) and in landscape (900px wide and up, over 520px tall: a large phone held sideways keeps the phone layout). */
const onTabletLayout = (device: Device) => device.kind === 'tablet'
const onTabletLandscape = (device: Device) => onTabletLayout(device) && device.orientation === 'landscape'

/** Today's container, which phones and the small landscape tablet keep. */
const PHONE_CONTAINER = 560
/** The wider container of the tablet layouts. */
const TABLET_CONTAINER = 900

test.beforeEach(async ({ page }) => {
  await openSetup(page)
})

test('the game mode picker shows three columns, two on a phone in portrait', async ({ page, device }) => {
  const expected = device.kind === 'phone' && device.orientation === 'portrait' ? 2 : 3
  expect(await columnCount(modeTiles(page))).toBe(expected)
})

test('setup uses a wider container on tablet layouts', async ({ page, device }) => {
  const { width } = await boxOf(page.getByRole('main'))
  if (onTabletLayout(device)) {
    expect(width).toBeGreaterThan(PHONE_CONTAINER + 100)
    expect(width).toBeLessThanOrEqual(TABLET_CONTAINER + 1)
  } else {
    expect(width).toBeLessThanOrEqual(PHONE_CONTAINER + 1)
  }
})

test.describe('on a tablet in landscape', () => {
  test.skip(({ device }) => !onTabletLandscape(device))

  test('the game mode sits on the left, the options on the right', async ({ page }, testInfo) => {
    const setup = setupScreen(page)

    await expectSideBySide(setup.game, setup.startScore)
    await expectStacked(setup.startScore, setup.maxRounds)
    await expectStacked(setup.maxRounds, setup.sound)
    expect(await columnCount(page.locator('main > section'))).toBe(2)
    await expectNoHorizontalOverflow(page)
    await saveScreenshot(page, testInfo, 'setup-game')
  })

  test('the players sit on the left, the start on the right', async ({ page }, testInfo) => {
    const setup = setupScreen(page)
    await setup.next.click()

    await expectSideBySide(setup.players, setup.throw)
    await expectNoHorizontalOverflow(page)
    await saveScreenshot(page, testInfo, 'setup-players')
  })
})

test.describe('elsewhere', () => {
  test.skip(({ device }) => onTabletLandscape(device))

  test('the game mode and the options are stacked in one column', async ({ page }, testInfo) => {
    const setup = setupScreen(page)

    await expectStacked(setup.game, setup.maxRounds)
    await expectStacked(setup.maxRounds, setup.sound)
    expect(await columnCount(page.locator('main > section'))).toBe(1)
    await expectNoHorizontalOverflow(page)
    await saveScreenshot(page, testInfo, 'setup-game')
  })

  test('the players and the start are stacked', async ({ page }, testInfo) => {
    const setup = setupScreen(page)
    await setup.next.click()

    await expectStacked(setup.players, setup.throw)
    await expectNoHorizontalOverflow(page)
    await saveScreenshot(page, testInfo, 'setup-players')
  })
})
