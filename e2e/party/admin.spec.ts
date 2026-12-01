import { isPhonePortrait } from '../support/devices'
import { matchScreen, useKeypad } from '../support/match'
import {
  adminPanel,
  enter,
  hostLobby,
  hostParty,
  joinParty,
  key,
  partyMatch,
  playParty,
  startPartyMatch,
  test,
} from '../support/party'
import { expect } from '../support/test'

// Party mode is device-independent logic over several phones: the phone in portrait covers it.
test.skip(({ device }) => !isPhonePortrait(device), 'party: phone in portrait only')

test.describe("the admin's controls", () => {
  test("the admin undoes a guest's dart from an earlier turn, and every phone follows", async ({ page, network }) => {
    const {
      phones: [ann, bob],
    } = await playParty(page, network, ['Ann', 'Bob'])
    await enter(page, 20, 20, 20)
    await enter(ann!, 19, 19, 19)
    await enter(bob!, 1)

    // Bob has thrown since: only the admin takes Ann's last dart back, through Bob's.
    await expect(matchScreen(ann!).undo).toBeDisabled()
    await matchScreen(page).undo.click()
    await matchScreen(page).undo.click()
    for (const phone of [page, ann!, bob!]) {
      await expect(matchScreen(phone).scoreboard).toContainText('463')
      await expect(matchScreen(phone).scoreboard).not.toContainText('500')
    }
    await expect(partyMatch(ann!).yourTurn).toBeVisible()
    await expect(partyMatch(bob!).yourTurn).toBeHidden()
  })

  test('the admin enters darts for a guest whose phone went offline', async ({ page, network }) => {
    const {
      phones: [ann, bob],
    } = await playParty(page, network, ['Ann', 'Bob'])
    await enter(page, 20, 20, 20)
    // Ann's phone leaves the party.
    await matchScreen(ann!).quit.click()
    await ann!.getByRole('dialog', { name: 'Leave the party?' }).getByRole('button', { name: 'Leave' }).click()
    await adminPanel(page).open()
    await expect(adminPanel(page).player('Ann')).toContainText('Offline')

    await enter(page, 19, 19, 19)
    await expect(matchScreen(page).scoreboard).toContainText('444')
    await expect(matchScreen(bob!).scoreboard).toContainText('444')
    await expect(partyMatch(bob!).yourTurn).toBeVisible()
  })

  test("a guest removed mid-match sees the removed screen, and the admin enters that player's darts", async ({
    page,
    network,
  }) => {
    const {
      phones: [ann, bob],
    } = await playParty(page, network, ['Ann', 'Bob'])
    await adminPanel(page).open()
    await adminPanel(page).remove('Ann')

    await expect(ann!.getByRole('heading', { name: 'You were removed from the party' })).toBeVisible()
    await expect(ann!.getByText('The admin enters your darts from now on.')).toBeVisible()
    await expect(adminPanel(page).player('Ann')).toContainText('No phone')
    // Ann stays in the match: Max, then Ann's turn, on the host's phone.
    await enter(page, 20, 20, 20)
    await enter(page, 19, 19, 19)
    for (const phone of [page, bob!]) await expect(matchScreen(phone).scoreboard).toContainText('444')
    await expect(partyMatch(bob!).yourTurn).toBeVisible()
  })

  test('a guest removed mid-match while offline sees the removed screen once back, and then starts afresh', async ({
    page,
    network,
  }) => {
    const {
      code,
      phones: [ann],
    } = await playParty(page, network, ['Ann'])
    await ann!.goto('about:blank')
    await expect(partyMatch(page).offline).toHaveText(/Offline: Ann/)
    await adminPanel(page).open()
    await adminPanel(page).remove('Ann')

    await ann!.goto(`/#/join/${code}`)
    await expect(ann!.getByRole('heading', { name: 'You were removed from the party' })).toBeVisible()
    await expect(ann!.getByText('The admin enters your darts from now on.')).toBeVisible()
    await expect(adminPanel(page).player('Ann')).toContainText('No phone')
    // The phone forgot the party: opening the link again asks for a name.
    await ann!.reload()
    await expect(ann!.getByRole('button', { name: 'Join', exact: true })).toBeVisible()
  })

  test('a rematch takes every phone back to the lobby, where a new guest joins before it starts', async ({
    page,
    network,
  }) => {
    // The admin only hosts a 1-player Clock match, and scores it for Ann.
    const code = await hostParty(page, 'Max')
    await page.getByText("I'm playing", { exact: true }).click()
    await page.getByRole('button', { name: /Change/ }).click()
    await page
      .getByRole('radiogroup', { name: 'Game' })
      .getByRole('radio', { name: /^Clock\b/ })
      .click()
    const ann = await network.phone()
    await joinParty(ann, code, 'Ann')
    await expect(hostLobby(page).players).toHaveText([/Ann/])
    await startPartyMatch(page)
    await useKeypad(page)
    for (let segment = 1; segment <= 20; segment++) await enter(page, segment)
    await matchScreen(page).keypad.getByRole('button', { name: /^25\b/ }).click()

    await page.getByRole('button', { name: 'Rematch' }).click()
    await expect(hostLobby(page).players).toHaveText([/Ann/])
    await expect(ann.getByText('The admin starts the match.', { exact: false })).toBeVisible()
    const bob = await network.phone()
    await joinParty(bob, code, 'Bob')
    await expect(hostLobby(page).players).toHaveText([/Ann/, /Bob/])

    await startPartyMatch(page)
    for (const phone of [page, ann, bob]) await expect(matchScreen(phone).board).toBeVisible()
    await useKeypad(ann)
    await expect(key(ann, 1)).toBeEnabled()
  })

  test('the admin ends the match mid-way: every phone goes back to the lobby', async ({ page, network }) => {
    const {
      phones: [ann],
    } = await playParty(page, network, ['Ann'])
    await enter(page, 20)
    await adminPanel(page).open()
    await adminPanel(page).endMatch()
    await expect(hostLobby(page).players).toHaveText([/Max/, /Ann/])
    await expect(ann!.getByRole('list', { name: 'Players' }).getByRole('listitem')).toHaveText([/Max/, /Ann/])
  })

  test('ending the party disconnects every guest, spectators too', async ({ page, network }) => {
    const {
      code,
      phones: [ann, bob],
    } = await playParty(page, network, ['Ann', 'Bob'])
    const zoe = await network.phone()
    await joinParty(zoe, code, 'Zoe')
    await expect(partyMatch(zoe).watching).toBeVisible()
    await enter(page, 20)

    await matchScreen(page).quit.click()
    await page.getByRole('dialog', { name: 'End the party?' }).getByRole('button', { name: 'End the party' }).click()
    for (const phone of [ann!, bob!, zoe])
      await expect(phone.getByRole('heading', { name: 'Party ended' })).toBeVisible()
  })
})

test.describe("the admin's lobby", () => {
  test('a guest removed from the lobby sees the removed screen', async ({ page, network }) => {
    const code = await hostParty(page, 'Max')
    const ann = await network.phone()
    await joinParty(ann, code, 'Ann')
    await hostLobby(page).player('Ann').getByRole('button', { name: 'Remove Ann' }).click()
    await expect(ann.getByRole('heading', { name: 'You were removed from the party' })).toBeVisible()
    await expect(ann.getByText('The admin took you off the players before the match.')).toBeVisible()
    await expect(ann.getByText(/enters your darts/)).toHaveCount(0)
    await expect(hostLobby(page).players).toHaveText([/Max/])
  })

  test('a guest removed from the lobby while offline sees the removed screen once back, and is not added again', async ({
    page,
    network,
  }) => {
    const code = await hostParty(page, 'Max')
    const ann = await network.phone()
    await joinParty(ann, code, 'Ann')
    await expect(hostLobby(page).player('Ann')).toContainText('Online')
    await ann.goto('about:blank')
    await expect(hostLobby(page).player('Ann')).toContainText('Offline')
    await hostLobby(page).player('Ann').getByRole('button', { name: 'Remove Ann' }).click()

    await ann.goto(`/#/join/${code}`)
    await expect(ann.getByRole('heading', { name: 'You were removed from the party' })).toBeVisible()
    await expect(ann.getByText('The admin took you off the players before the match.')).toBeVisible()
    await expect(hostLobby(page).players).toHaveText([/Max/])
    // The phone forgot the party: opening the link again asks for a name.
    await ann.reload()
    await expect(ann.getByRole('button', { name: 'Join', exact: true })).toBeVisible()
    await expect(hostLobby(page).players).toHaveText([/Max/])
  })

  test('the admin cannot play once the party has 8 players', async ({ page }) => {
    await hostParty(page, 'Max')
    const playing = page.getByRole('checkbox', { name: "I'm playing" })
    const toggle = page.getByText("I'm playing", { exact: true })
    await toggle.click()
    await expect(playing).not.toBeChecked()
    for (const name of ['Ann', 'Bea', 'Cid', 'Dan', 'Eve', 'Fay', 'Gus', 'Hal']) {
      await hostLobby(page).newPlayer.fill(name)
      await hostLobby(page).add.click()
    }
    await toggle.click()
    await expect(page.getByRole('alert')).toHaveText(/remove a player to play yourself/)
    await expect(playing).not.toBeChecked()
    await expect(hostLobby(page).players).toHaveCount(8)
    await expect(hostLobby(page).player('Max')).toHaveCount(0)
  })

  test('a guest is turned away once the party has 8 players', async ({ page, network }) => {
    const code = await hostParty(page, 'Max')
    for (const name of ['Bea', 'Cid', 'Dan', 'Eve', 'Fay', 'Gus', 'Hal']) {
      await hostLobby(page).newPlayer.fill(name)
      await hostLobby(page).add.click()
    }
    await expect(hostLobby(page).players).toHaveCount(8)
    const zoe = await network.phone()
    await joinParty(zoe, code, 'Zoe')
    await expect(zoe.getByRole('alert')).toHaveText(/The party is full/)
    await expect(hostLobby(page).players).toHaveCount(8)
  })
})
