import { expectCappedAndCentred } from '../support/geometry'
import { startX01 } from '../support/match'
import { finishClockMatch, openQuitDialog, openSetup, winnerOverlay } from '../support/screens'
import { saveScreenshot } from '../support/screenshot'
import { expect, test } from '../support/test'

/** Dialogs and overlays stay compact on every device: about 560px at most. */
const DIALOG_MAX = 560

test('the winner overlay is compact and centred', async ({ page }, testInfo) => {
  await finishClockMatch(page)

  await expectCappedAndCentred(winnerOverlay(page), DIALOG_MAX)
  await saveScreenshot(page, testInfo, 'winner')
})

test('the confirm dialog is compact and centred', async ({ page }, testInfo) => {
  await startX01(page)
  const dialog = await openQuitDialog(page)

  await expectCappedAndCentred(dialog, DIALOG_MAX)
  await saveScreenshot(page, testInfo, 'confirm')
})

test('a toast is compact and centred', async ({ page }, testInfo) => {
  await openSetup(page)
  // Tapping the logo seven times finds an easter egg, announced by a toast.
  const logo = page.getByRole('main').locator('header svg').first()
  for (let tap = 0; tap < 7; tap++) await logo.click()
  const toast = page.getByRole('status').filter({ hasText: 'Secret found' }).locator(':scope > div')
  await expect(toast).toBeVisible()

  await expectCappedAndCentred(toast, DIALOG_MAX)
  await saveScreenshot(page, testInfo, 'toast')
})
