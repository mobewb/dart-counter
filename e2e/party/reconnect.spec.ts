import type { Page } from '@playwright/test'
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

/** Max hosts an X01 501 match against Ann, who joins from her own phone. */
async function maxAgainstAnn(page: Page, network: { phone(): Promise<Page> }) {
  const {
    code,
    phones: [ann],
  } = await playParty(page, network, ['Ann'])
  return { code, ann: ann! }
}

/** How many darts the host's phone has saved of the match in progress. */
const savedDarts = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<number>((resolve, reject) => {
        const opening = indexedDB.open('dart-counter')
        opening.onerror = () => reject(opening.error)
        opening.onsuccess = () => {
          const read = opening.result.transaction('current').objectStore('current').get('current')
          read.onsuccess = () => resolve(read.result?.darts.length ?? 0)
        }
      }),
  )

test.describe('reconnecting to a party', () => {
  test('a guest who reloads mid-match is back as the same player, with the same score', async ({ page, network }) => {
    const { ann } = await maxAgainstAnn(page, network)
    await enter(page, 20, 20, 20)
    await enter(ann, 19)
    await expect(matchScreen(page).scoreboard).toContainText('482')

    await ann.reload()
    await expect(matchScreen(ann).board).toBeVisible()
    await expect(matchScreen(ann).scoreboard).toContainText('441')
    await expect(matchScreen(ann).scoreboard).toContainText('482')
    // Still Ann's turn, on Ann's phone.
    await expect(partyMatch(ann).yourTurn).toBeVisible()
    await useKeypad(ann)
    await enter(ann, 19)
    await expect(matchScreen(page).scoreboard).toContainText('463')
  })

  test('a guest who typed the room code is back in the party after a reload', async ({ page, network }) => {
    const code = await hostParty(page, 'Max')
    const ann = await network.phone()
    await ann.goto('/')
    await ann.getByRole('button', { name: 'Join a party' }).click()
    await ann.getByRole('textbox', { name: 'Room code' }).fill(code)
    await ann.getByRole('textbox', { name: 'Your name' }).fill('Ann')
    await ann.getByRole('button', { name: 'Join', exact: true }).click()
    await expect(hostLobby(page).players).toHaveText([/Max/, /Ann/])

    await ann.reload()
    await expect(ann.getByRole('list', { name: 'Players' })).toContainText('(you)')
    await expect(hostLobby(page).players).toHaveText([/Max/, /Ann/])
    await expect(hostLobby(page).player('Ann')).toContainText('Online')
  })

  test('a disconnected guest shows as offline on the host, and online again once back', async ({ page, network }) => {
    const { code, ann } = await maxAgainstAnn(page, network)
    await expect(partyMatch(page).offline).toBeHidden()

    await ann.goto('about:blank')
    await expect(partyMatch(page).offline).toHaveText(/Offline: Ann/)

    await ann.goto(`/#/join/${code}`)
    await expect(matchScreen(ann).board).toBeVisible()
    await expect(partyMatch(page).offline).toBeHidden()
  })

  test('while the host is away, guests wait and cannot enter darts; play resumes when it comes back', async ({
    page,
    network,
  }) => {
    const { ann } = await maxAgainstAnn(page, network)
    await enter(page, 20, 20, 20)
    await expect(partyMatch(ann).yourTurn).toBeVisible()
    await expect.poll(() => savedDarts(page)).toBe(3)

    await page.goto('about:blank')
    await expect(partyMatch(ann).waitingForHost).toBeVisible()
    await expect(key(ann, 19)).toBeDisabled()

    // The host's app reloads: the saved match, under the same room code.
    await page.goto('/')
    await expect(matchScreen(page).scoreboard).toContainText('441')
    await expect(partyMatch(ann).waitingForHost).toBeHidden()
    await enter(ann, 19)
    await expect(matchScreen(page).scoreboard).toContainText('482')
  })

  test('a phone the admin removed mid-match is still turned away after the host reloads', async ({ page, network }) => {
    const { code, ann } = await maxAgainstAnn(page, network)
    await adminPanel(page).open()
    await adminPanel(page).remove('Ann')
    await expect(ann.getByRole('heading', { name: 'You were removed from the party' })).toBeVisible()

    await page.reload()
    await expect(matchScreen(page).board).toBeVisible()
    await ann.goto('about:blank')
    await joinParty(ann, code, 'Ann')
    await expect(ann.getByRole('heading', { name: 'You were removed from the party' })).toBeVisible()
    await expect(ann.getByText('The admin enters your darts from now on.')).toBeVisible()
    await adminPanel(page).open()
    await expect(adminPanel(page).player('Ann')).toContainText('No phone')
  })

  test("the host's lobby comes back after a reload, with its code and players", async ({ page, network }) => {
    const code = await hostParty(page, 'Max')
    const ann = await network.phone()
    await joinParty(ann, code, 'Ann')
    await expect(hostLobby(page).player('Ann')).toContainText('Online')

    await page.reload()
    await expect(hostLobby(page).code).toHaveText(code)
    await expect(hostLobby(page).players).toHaveText([/Max/, /Ann/])
    await expect(hostLobby(page).player('Ann')).toContainText('Online')

    await startPartyMatch(page)
    await expect(matchScreen(ann).board).toBeVisible()
  })

  test('after a reload, the host is still the admin, and the lobby the match went back to comes back too', async ({
    page,
    network,
  }) => {
    const { code, ann } = await maxAgainstAnn(page, network)
    await page.reload()
    await expect(matchScreen(page).board).toBeVisible()
    await adminPanel(page).open()
    await expect(adminPanel(page).player('Max')).toContainText('Host')

    await adminPanel(page).endMatch()
    await expect(hostLobby(page).players).toHaveText([/Max/, /Ann/])
    await page.reload()
    await expect(hostLobby(page).code).toHaveText(code)
    await expect(hostLobby(page).players).toHaveText([/Max/, /Ann/])
    await expect(hostLobby(page).player('Ann')).toContainText('Online')
    await startPartyMatch(page)
    await expect(matchScreen(ann).board).toBeVisible()
  })

  test('a guest with no host to reach is told why, after a while', async ({ network }) => {
    const lost = await network.phone()
    await joinParty(lost, 'ZZZZZZ', 'Ann')
    await expect(lost.getByRole('alert')).toHaveText(
      "Couldn't connect to the party. Check your internet connection, or ask the admin to enter your darts.",
    )
    const perdu = await network.phone({ locale: 'fr-FR' })
    await perdu.goto('/#/join/ZZZZZZ')
    await perdu.getByRole('textbox', { name: 'Votre nom' }).fill('Ann')
    await perdu.getByRole('button', { name: 'Rejoindre', exact: true }).click()
    await expect(perdu.getByRole('alert')).toHaveText(
      "Connexion à la partie impossible. Vérifiez votre connexion internet, ou demandez à l'admin de saisir vos fléchettes.",
    )
  })

  test('the host keeps its screen awake during the party, again after coming back to the app', async ({ page }) => {
    await page.addInitScript(() => {
      const w = window as unknown as { locks: { released: boolean }[] }
      w.locks = []
      Object.defineProperty(navigator, 'wakeLock', {
        configurable: true,
        value: {
          request: async () => {
            const lock = {
              released: false,
              release: async () => void (lock.released = true),
              addEventListener() {},
              removeEventListener() {},
            }
            w.locks.push(lock)
            return lock
          },
        },
      })
    })
    const held = () =>
      page.evaluate(
        () => (window as unknown as { locks: { released: boolean }[] }).locks.filter((l) => !l.released).length,
      )
    const requested = () => page.evaluate(() => (window as unknown as { locks: unknown[] }).locks.length)
    await hostParty(page, 'Max')
    await expect.poll(held).toBe(1)

    // The browser lets the lock go while the app is hidden; it is asked again once visible.
    await page.evaluate(() => {
      ;(window as unknown as { locks: { released: boolean }[] }).locks.forEach((l) => (l.released = true))
      document.dispatchEvent(new Event('visibilitychange'))
    })
    await expect.poll(held).toBe(1)
    expect(await requested()).toBe(2)
  })
})
