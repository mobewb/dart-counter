import { isTablet } from '../support/devices'
import { columnCount, expectNoHorizontalOverflow } from '../support/geometry'
import { historyMatches, openMatchHistory } from '../support/screens'
import { saveScreenshot } from '../support/screenshot'
import { expect, test } from '../support/test'

test('the match history lists matches in two columns on tablet layouts, one elsewhere', async ({
  page,
  device,
}, testInfo) => {
  test.slow() // Two matches are played through the UI first.
  await openMatchHistory(page)

  expect(await columnCount(historyMatches(page))).toBe(isTablet(device) ? 2 : 1)
  await expectNoHorizontalOverflow(page)
  await saveScreenshot(page, testInfo, 'history')
})
