import { isPhonePortrait } from '../support/devices'
import { hostLobby, hostParty, joinParty, test } from '../support/party'
import { expect } from '../support/test'

// Party mode is device-independent logic over several phones: the phone in portrait covers it.
test.skip(({ device }) => !isPhonePortrait(device), 'party: phone in portrait only')

test.describe('the party lobby', () => {
  test("two guests on their own phones appear in the host's lobby by name", async ({ page, network }) => {
    const code = await hostParty(page, 'Max')
    const ann = await network.phone()
    const bob = await network.phone()
    await joinParty(ann, code, 'Ann')
    await joinParty(bob, code, 'Bob')

    await expect(hostLobby(page).players).toHaveText([/Max/, /Ann/, /Bob/])
    // The list is live on the guests' phones too.
    await expect(ann.getByRole('list', { name: 'Players' }).getByRole('listitem')).toHaveText([/Max/, /Ann/, /Bob/])
    await expect(bob.getByRole('list', { name: 'Players' }).getByRole('listitem')).toHaveText([/Max/, /Ann/, /Bob/])
  })

  test('a name already in the party is refused', async ({ page, network }) => {
    const code = await hostParty(page, 'Max')
    const ann = await network.phone()
    const impostor = await network.phone()
    await joinParty(ann, code, 'Ann')
    await expect(hostLobby(page).player('Ann')).toBeVisible()
    await joinParty(impostor, code, 'ann')

    await expect(impostor.getByRole('alert')).toHaveText(/already taken/)
    await impostor.getByRole('textbox', { name: 'Your name' }).fill('Annie')
    await impostor.getByRole('button', { name: 'Join', exact: true }).click()
    await expect(hostLobby(page).players).toHaveText([/Max/, /Ann/, /Annie/])
  })

  test('the admin links a guest to a player with no device, and removes a player', async ({ page, network }) => {
    const code = await hostParty(page, 'Max')
    const lobby = hostLobby(page)
    await lobby.newPlayer.fill('Cid')
    await lobby.add.click()
    const guest = await network.phone()
    await joinParty(guest, code, 'Cidou')
    await expect(lobby.players).toHaveText([/Max/, /Cid/, /Cidou/])

    await lobby.player('Cidou').getByRole('combobox', { name: 'Link Cidou to' }).selectOption('Cid')
    await expect(lobby.players).toHaveText([/Max/, /Cid/])
    await expect(
      guest.getByRole('list', { name: 'Players' }).getByRole('listitem').filter({ hasText: 'Cid' }),
    ).toHaveText(/you/i)

    await lobby.newPlayer.fill('Dan')
    await lobby.add.click()
    await lobby.player('Dan').getByRole('button', { name: 'Remove Dan' }).click()
    await expect(lobby.players).toHaveText([/Max/, /Cid/])
  })

  test('an invite link opens the join screen for its code; a code can be typed too', async ({ page, network }) => {
    const code = await hostParty(page, 'Max')
    const linked = await network.phone()
    await linked.goto(`/#/join/${code.toLowerCase()}`)
    await expect(linked.getByRole('heading', { name: 'Join a party' })).toBeVisible()
    await expect(linked.getByText(code, { exact: true })).toBeVisible()

    const typed = await network.phone()
    await typed.goto('/')
    await typed.getByRole('button', { name: 'Join a party' }).click()
    await typed.getByRole('textbox', { name: 'Room code' }).fill(code)
    await typed.getByRole('textbox', { name: 'Your name' }).fill('Eve')
    await typed.getByRole('button', { name: 'Join', exact: true }).click()
    await expect(hostLobby(page).player('Eve')).toBeVisible()
  })
})
