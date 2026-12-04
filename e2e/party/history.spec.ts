import type { Page } from '@playwright/test'
import { isPhonePortrait } from '../support/devices'
import { matchScreen, useKeypad } from '../support/match'
import { hostLobby, hostParty, joinParty, partyMatch, startPartyMatch, test } from '../support/party'
import { historyMatches } from '../support/screens'
import { expect } from '../support/test'

// Party mode is device-independent logic over several phones: the phone in portrait covers it.
test.skip(({ device }) => !isPhonePortrait(device), 'party: phone in portrait only')

/** The winner overlay once Ann won. */
const won = (phone: Page) => phone.getByRole('dialog', { name: 'Ann' })

/** Leaves the finished party from a guest's phone and opens its match history. */
async function guestHistory(phone: Page) {
  await won(phone).getByRole('button', { name: 'Leave' }).click()
  await phone.getByRole('button', { name: 'History' }).click()
  await phone.getByRole('radiogroup', { name: 'History' }).getByRole('radio', { name: 'Matches' }).click()
  return historyMatches(phone)
}

test.describe("a party match in the guests' history", () => {
  test('a guest keeps the finished match and sees what they unlocked; a spectator keeps nothing', async ({
    page,
    network,
  }) => {
    test.slow() // A whole Around the Clock match is played through the UI.
    const code = await hostParty(page, 'Max')
    await page.getByRole('button', { name: /Change/ }).click()
    await page
      .getByRole('radiogroup', { name: 'Game' })
      .getByRole('radio', { name: /^Clock\b/ })
      .click()
    const ann = await network.phone()
    await joinParty(ann, code, 'Ann')
    await expect(hostLobby(page).players).toHaveText([/Max/, /Ann/])
    await startPartyMatch(page)
    const zoe = await network.phone()
    await joinParty(zoe, code, 'Zoe')
    await expect(partyMatch(zoe).watching).toBeVisible()
    for (const phone of [page, ann]) await useKeypad(phone)

    // Max misses every dart; Ann hits 1 to 20, then the bull.
    const targets: (string | RegExp)[] = [...Array.from({ length: 20 }, (_, i) => String(i + 1)), /^25\b/]
    for (let visit = 0; visit < 7; visit++) {
      for (let i = 0; i < 3; i++) await matchScreen(page).miss.click()
      await expect(partyMatch(ann).yourTurn).toBeVisible()
      for (const target of targets.slice(visit * 3, visit * 3 + 3)) {
        await matchScreen(ann)
          .keypad.getByRole('button', { name: target, exact: typeof target === 'string' })
          .click()
      }
    }

    // Ann's phone tells what Ann unlocked, not what Max did.
    const unlocks = won(ann).getByRole('region', { name: 'Unlocked this match' }).getByRole('listitem')
    await expect(unlocks.filter({ hasText: 'First blood' })).toContainText('Ann')
    await expect(unlocks.filter({ hasText: 'Max' })).toHaveCount(0)

    const matches = await guestHistory(ann)
    await expect(matches).toHaveCount(1)
    await expect(matches.getByRole('listitem').filter({ hasText: 'winner' })).toContainText('Ann')
    await expect(matches.getByRole('listitem').filter({ hasText: 'Max' })).toBeVisible()

    await expect(await guestHistory(zoe)).toHaveCount(0)
  })
})
