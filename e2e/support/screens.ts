import { expect, type Page } from '@playwright/test'
import { matchScreen, startMatch, useKeypad } from './match'

/**
 * Reaches the screens around a match through the UI, the way a player does:
 * setup, the match history, the winner overlay and the confirm dialog.
 * Nothing is seeded through storage.
 */

/** Opens setup on a fresh browser: the game step, with every game mode shown. */
export async function openSetup(page: Page) {
  await page.goto('/')
  await expect(modeTiles(page).first()).toBeVisible()
  return setupScreen(page)
}

/** The areas of setup's game step, and of its players step once reached. */
export function setupScreen(page: Page) {
  const card = (heading: string) => page.locator('section').filter({ has: page.getByRole('heading', { name: heading, exact: true }) })
  return {
    /** The game mode card: the game mode picker and its hint. */
    gameMode: card('Game'),
    /** The option cards beside it: X01's start score first. */
    startScore: card('Start score'),
    maxRounds: card('Max rounds'),
    sound: card('Sound'),
    next: page.getByRole('button', { name: /Next: players/ }),
    /** The players step. */
    players: card('Players'),
    throw: page.getByRole('button', { name: 'Throw!' }),
  }
}

/** The game mode picker's tiles. */
export const modeTiles = (page: Page) => page.getByRole('radiogroup', { name: 'Game' }).getByRole('radio')

/**
 * Plays a 1-player Around the Clock match to its end on the keypad: 1 to 20,
 * then the bull. Leaves the winner overlay open.
 */
export async function finishClockMatch(page: Page) {
  await startMatch(page, 'Clock', { players: 1 })
  await playClockToTheEnd(page)
}

/** From a fresh Around the Clock match, hits the whole sequence. */
async function playClockToTheEnd(page: Page) {
  const screen = matchScreen(page)
  await useKeypad(page)
  for (let segment = 1; segment <= 20; segment++) {
    await screen.keypad.getByRole('button', { name: String(segment), exact: true }).click()
  }
  await screen.keypad.getByRole('button', { name: /^25\b/ }).click()
  await expect(winnerOverlay(page)).toBeVisible()
}

/** The winner overlay's card. */
export const winnerOverlay = (page: Page) => page.getByRole('dialog', { name: 'Player 1' })

/**
 * Finishes two matches through the UI (a match, then its rematch), and opens
 * their list in the match history.
 */
export async function openMatchHistory(page: Page) {
  await finishClockMatch(page)
  await page.getByRole('button', { name: 'Rematch' }).click()
  await expect(matchScreen(page).board).toBeVisible()
  await playClockToTheEnd(page)
  await page.getByRole('button', { name: 'New game' }).click()
  await page.getByRole('button', { name: 'History' }).click()
  await page.getByRole('radiogroup', { name: 'History' }).getByRole('radio', { name: 'Matches' }).click()
  await expect(historyMatches(page)).toHaveCount(2)
}

/** The finished matches listed in the match history. */
export const historyMatches = (page: Page) => page.getByRole('article')

/** Throws a dart, then asks to quit the match: the confirm dialog opens. Returns its card. */
export async function openQuitDialog(page: Page) {
  const screen = matchScreen(page)
  await screen.miss.click()
  await page.getByRole('button', { name: 'Quit' }).click()
  // The native dialog fills the screen as its own backdrop; the card is what the player sees.
  const card = page.getByRole('dialog', { name: 'Quit this match?' }).locator(':scope > div')
  await expect(card).toBeVisible()
  return card
}
