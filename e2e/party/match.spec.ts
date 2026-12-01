import type { Page } from '@playwright/test'
import { isPhonePortrait } from '../support/devices'
import { matchScreen, useKeypad } from '../support/match'
import { hostLobby, hostParty, joinParty, partyMatch, startPartyMatch, test } from '../support/party'
import { expect } from '../support/test'

// Party mode is device-independent logic over several phones: the phone in portrait covers it.
test.skip(({ device }) => !isPhonePortrait(device), 'party: phone in portrait only')

/** Hosts a party as Max, has each guest join on their own phone, and starts the match from the lobby (X01 501 by default). */
async function playParty(page: Page, network: { phone(): Promise<Page> }, guests: string[], { teams = false } = {}) {
  const code = await hostParty(page, 'Max')
  const phones: Page[] = []
  for (const name of guests) {
    const phone = await network.phone()
    await joinParty(phone, code, name)
    phones.push(phone)
  }
  await expect(hostLobby(page).players).toHaveText(['Max', ...guests].map((name) => new RegExp(name)))
  if (teams) await hostLobby(page).teams.click()
  await startPartyMatch(page)
  for (const phone of [page, ...phones]) {
    await expect(matchScreen(phone).board).toBeVisible()
    await useKeypad(phone)
  }
  return { code, phones }
}

/** The keypad's button for a single `segment`. */
const key = (page: Page, segment: number) => matchScreen(page).keypad.getByRole('button', { name: String(segment), exact: true })

/** Enters singles on a phone's keypad. */
async function enter(page: Page, ...segments: number[]) {
  for (const segment of segments) await key(page, segment).click()
}

test.describe('a live party match', () => {
  test('in X01, each guest enters darts only on their turn, and every phone shows the same score', async ({ page, network }) => {
    const { phones: [ann, bob] } = await playParty(page, network, ['Ann', 'Bob'])

    // Max starts, on the host's phone; the guests wait.
    await expect(key(ann!, 20)).toBeDisabled()
    await expect(key(bob!, 20)).toBeDisabled()
    await enter(page, 20, 20, 20)

    await expect(partyMatch(ann!).yourTurn).toBeVisible()
    await expect(key(ann!, 20)).toBeEnabled()
    await expect(key(bob!, 20)).toBeDisabled()
    await expect(partyMatch(bob!).yourTurn).toBeHidden()
    await enter(ann!, 19, 19, 19)

    await expect(key(ann!, 20)).toBeDisabled()
    await expect(partyMatch(bob!).yourTurn).toBeVisible()
    await enter(bob!, 1)

    // Max 501 − 60, Ann 501 − 57, Bob 501 − 1: the same on every phone.
    for (const phone of [page, ann!, bob!]) {
      for (const score of ['441', '444', '500']) await expect(matchScreen(phone).scoreboard).toContainText(score)
    }
  })

  test('in a team match, either team member\'s phone enters darts on the team\'s turn', async ({ page, network }) => {
    // Max & Bob against Ann & Cid, Max's team first.
    const { phones: [ann, bob, cid] } = await playParty(page, network, ['Ann', 'Bob', 'Cid'], { teams: true })

    await expect(key(ann!, 20)).toBeDisabled()
    await expect(key(cid!, 20)).toBeDisabled()
    await enter(bob!, 20)
    await enter(page, 20)
    await enter(bob!, 20)

    await expect(key(bob!, 20)).toBeDisabled()
    await enter(cid!, 1)
    await enter(ann!, 1)
    await enter(cid!, 1)

    for (const phone of [page, ann!, bob!, cid!]) {
      await expect(matchScreen(phone).scoreboard).toContainText('441')
      await expect(matchScreen(phone).scoreboard).toContainText('498')
    }
  })

  test('a guest undoes their own darts within their turn, not once the next side has thrown', async ({ page, network }) => {
    const { phones: [ann] } = await playParty(page, network, ['Ann'])
    await enter(page, 20, 20, 20)
    await expect(matchScreen(ann!).undo).toBeDisabled()

    await enter(ann!, 20, 20)
    await expect(matchScreen(page).scoreboard).toContainText('461')
    await matchScreen(ann!).undo.click()
    await expect(matchScreen(page).scoreboard).toContainText('481')
    await expect(matchScreen(ann!).scoreboard).toContainText('481')

    await enter(ann!, 20, 20)
    await expect(matchScreen(ann!).undo).toBeEnabled()
    await enter(page, 1)
    await expect(matchScreen(ann!).undo).toBeDisabled()
  })

  test('a phone that joins after the start watches the match, read-only', async ({ page, network }) => {
    const { code } = await playParty(page, network, ['Ann'])
    await enter(page, 20)

    const zoe = await network.phone()
    await joinParty(zoe, code, 'Zoe')
    await expect(partyMatch(zoe).watching).toBeVisible()
    await expect(matchScreen(zoe).scoreboard).toContainText('481')
    await expect(matchScreen(zoe).miss).toBeDisabled()
    await expect(matchScreen(zoe).undo).toBeDisabled()
  })

  test('the caller speaks on the host, and on a guest only once turned on there', async ({ page, network }) => {
    const said = (phone: Page) => phone.evaluate(() => (window as unknown as { said: string[] }).said.length)
    const listen = (phone: Page) => phone.addInitScript(() => {
      const said: string[] = []
      ;(window as unknown as { said: string[] }).said = said
      Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: { speak: (u: SpeechSynthesisUtterance) => said.push(u.text), cancel() {}, getVoices: () => [] } })
    })
    await listen(page)
    await page.goto('/')
    await page.getByText('Caller voice').click()
    const code = await hostParty(page, 'Max')
    const ann = await network.phone()
    await listen(ann)
    await joinParty(ann, code, 'Ann')
    await expect(hostLobby(page).player('Ann')).toBeVisible()
    await startPartyMatch(page)
    await useKeypad(page)

    await enter(page, 20, 20, 20)
    await expect.poll(() => said(page)).toBeGreaterThan(0)
    await expect(matchScreen(ann).scoreboard).toContainText('441')
    expect(await said(ann)).toBe(0)

    await partyMatch(ann).sound.click()
    await useKeypad(ann)
    await enter(ann, 20, 20, 20)
    await expect.poll(() => said(ann)).toBeGreaterThan(0)
  })
})
