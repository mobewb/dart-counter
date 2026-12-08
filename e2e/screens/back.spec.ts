import type { Page } from '@playwright/test'
import { matchScreen, startMatch } from '../support/match'
import { modeTiles, openSetup, setupScreen } from '../support/screens'
import { expect, test } from '../support/test'

/**
 * The phone's Back button (Android's back gesture) inside the app. Screens
 * follow the app's state, not the address bar: without the app's own history
 * entry, Back left the app from any screen, onto a blank page.
 */

const quitDialog = (page: Page) => page.getByRole('dialog', { name: 'Quit this match?' })

test('Back from the match history returns to setup, and Back again leaves the app', async ({ page }) => {
  await openSetup(page)
  await page.getByRole('button', { name: 'History' }).click()
  await expect(page.getByRole('heading', { name: 'History' })).toBeVisible()

  await page.goBack()
  await expect(modeTiles(page).first()).toBeVisible()
  expect(page.url()).not.toBe('about:blank')

  // The app's first screen: Back leaves the app as it does everywhere else.
  await page.goBack()
  expect(page.url()).toBe('about:blank')
})

test('Back from the players step returns to the game step', async ({ page }) => {
  const setup = await openSetup(page)
  await setup.next.click()
  await expect(setup.players).toBeVisible()

  await page.goBack()
  await expect(setup.next).toBeVisible()
  await expect(setupScreen(page).players).toBeHidden()
})

test('Back in a match asks to quit it, and Back again keeps playing', async ({ page }) => {
  await startMatch(page, 'Clock', { players: 1 })
  const screen = matchScreen(page)
  await screen.miss.click()

  await page.goBack()
  await expect(quitDialog(page)).toBeVisible()

  // Android's Back on an open dialog is a close request, as Escape is: it keeps playing, as the cancel button does.
  await page.keyboard.press('Escape')
  await expect(quitDialog(page)).toBeHidden()
  await expect(screen.board).toBeVisible()

  // Back again, once the player has touched the page: Chrome skips history entries added without a tap.
  await screen.scoreboard.click({ position: { x: 1, y: 1 } })
  await page.goBack()
  await expect(quitDialog(page)).toBeVisible()
  await quitDialog(page).getByRole('button', { name: 'Keep playing' }).click()
  await expect(quitDialog(page)).toBeHidden()
  await page.goBack()
  await expect(quitDialog(page)).toBeVisible()
  await quitDialog(page).getByRole('button', { name: 'Quit' }).click()
  await expect(setupScreen(page).next).toBeVisible()
})

test('Back on a fresh match, before any dart, returns to setup', async ({ page }) => {
  await startMatch(page, 'Clock', { players: 1 })
  await expect(matchScreen(page).board).toBeVisible()

  await page.goBack()
  await expect(setupScreen(page).next).toBeVisible()
})

test('Back in a match resumed after a reload stays in the app', async ({ page }) => {
  await startMatch(page, 'Clock', { players: 1 })
  const screen = matchScreen(page)
  await page.reload()
  await expect(screen.board).toBeVisible()

  await screen.scoreboard.click({ position: { x: 1, y: 1 } })
  await page.goBack()
  await expect(setupScreen(page).next).toBeVisible()
})

test('Back from the join screen returns to setup', async ({ page }) => {
  await openSetup(page)
  await page.getByRole('button', { name: /Join/ }).first().click()
  await expect(page).toHaveURL(/#\/join$/)

  await page.goBack()
  await expect(modeTiles(page).first()).toBeVisible()
  await expect(page).not.toHaveURL(/#\/join/)
})

test('Back from a screen closed by its own button leaves the app', async ({ page }) => {
  await openSetup(page)
  await page.getByRole('button', { name: 'History' }).click()
  await page.getByRole('button', { name: 'Back' }).click()
  await expect(modeTiles(page).first()).toBeVisible()

  await page.goBack()
  expect(page.url()).toBe('about:blank')
})
