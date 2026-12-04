import { browserDefaults, emulate, isPhonePortrait } from '../support/devices'
import { matchScreen, useKeypad } from '../support/match'
import { enter, hostLobby, hostParty, joinParty, partyMatch, startPartyMatch } from '../support/party'
import { expect, test } from '../support/test'

/*
 * The one smoke test over the real network: no fake transport, the phones
 * talk through the relay Worker run locally (`wrangler dev`, the second web
 * server of playwright.config.ts, which the app is built to point at).
 * Every other party spec runs over the fake transport.
 */

test.skip(({ device }) => !isPhonePortrait(device), 'party: phone in portrait only')

test('a host and a guest play over the relay, and a host reload keeps the room code', async ({
  page,
  browser,
  device,
  baseURL,
}) => {
  const code = await hostParty(page, 'Max')
  const annPhone = await browser.newContext({ ...browserDefaults, ...emulate(device), baseURL })
  const ann = await annPhone.newPage()
  await joinParty(ann, code, 'Ann')
  await expect(hostLobby(page).player('Ann')).toContainText('Online')

  // The host's app reloads: the same room, the same code, and Ann comes back to it.
  await page.reload()
  await expect(hostLobby(page).code).toHaveText(code)
  await expect(hostLobby(page).player('Ann')).toContainText('Online')

  await startPartyMatch(page)
  for (const phone of [page, ann]) {
    await expect(matchScreen(phone).board).toBeVisible()
    await useKeypad(phone)
  }
  await enter(page, 20, 20, 20)
  await expect(partyMatch(ann).yourTurn).toBeVisible()
  await enter(ann, 19, 19, 19)

  for (const phone of [page, ann]) {
    await expect(matchScreen(phone).scoreboard).toContainText('441')
    await expect(matchScreen(phone).scoreboard).toContainText('444')
  }
  await annPhone.close()
})
