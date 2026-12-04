import { expect, type Page } from '@playwright/test'

/**
 * Sets up a match through the UI, the way a player does: pick the game mode,
 * add players, start. Nothing is seeded through storage. The page must be a
 * fresh browser (each Playwright test is), so setup opens on the mode picker.
 */

/** A game mode as the picker names it (English UI). */
export type GameModeName = 'X01' | 'Cricket' | 'Crazy Cricket' | 'Clock' | 'Killer' | '321'

export interface MatchOptions {
  /** How many players (1 to 8); the setup starts with 2. */
  players?: number
}

export async function startMatch(page: Page, mode: GameModeName, { players = 2 }: MatchOptions = {}) {
  await page.goto('/')
  // The tile's name starts with the mode, followed by its tagline.
  await page
    .getByRole('radiogroup', { name: 'Game' })
    .getByRole('radio', { name: new RegExp(`^${escape(mode)}\\b`) })
    .click()
  await page.getByRole('button', { name: /Next: players/ }).click()

  const more = page.getByRole('button', { name: 'Players, more' })
  const fewer = page.getByRole('button', { name: 'Players, fewer' })
  const count = page.getByRole('group', { name: 'Players' }).locator('output')
  while (Number(await count.textContent()) < players) await more.click()
  while (Number(await count.textContent()) > players) await fewer.click()
  await expect(count).toHaveText(String(players))

  await page.getByRole('button', { name: 'Throw!' }).click()
  await expect(matchScreen(page).board).toBeVisible()
}

export const startX01 = (page: Page, options?: MatchOptions) => startMatch(page, 'X01', options)

/** A Cricket match with 8 sides by default: the widest scoreboard. */
export const startCricket = (page: Page, { players = 8 }: MatchOptions = {}) => startMatch(page, 'Cricket', { players })

export const startKiller = (page: Page, options?: MatchOptions) => startMatch(page, 'Killer', options)

/** Switches the match's input from the dartboard to the keypad. */
export async function useKeypad(page: Page) {
  await page.getByRole('radiogroup', { name: 'Input' }).getByRole('radio', { name: 'Pad' }).click()
  await expect(matchScreen(page).keypad).toBeVisible()
}

/** The areas of the match screen. */
export function matchScreen(page: Page) {
  return {
    /** The top bar: quit, the match info, undo. */
    topbar: page.getByTestId('topbar'),
    /** The mode's scoreboard view: X01's orbit, Cricket's table, Killer's orbit… */
    scoreboard: page.getByTestId('scoreboard'),
    /** The turn: the thrower, chips and the 3 dart slots. */
    turn: page.getByTestId('turn'),
    /** The input section: the input switch, then the dartboard and Miss, or the keypad. */
    input: page.getByTestId('input'),
    inputSwitch: page.getByRole('radiogroup', { name: 'Input' }),
    board: page.getByRole('group', { name: 'Board' }),
    miss: page.getByTestId('input').getByRole('button', { name: 'Miss', exact: true }),
    keypad: page.getByTestId('keypad'),
    undo: page.getByRole('button', { name: 'Undo' }),
    quit: page.getByRole('button', { name: 'Quit' }),
  }
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
