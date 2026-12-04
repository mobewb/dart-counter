import { expect, type Browser, type BrowserContext, type BrowserContextOptions, type Page } from '@playwright/test'
import { browserDefaults, emulate, type Device } from './devices'
import { matchScreen, useKeypad } from './match'
import { test as base } from './test'

/**
 * Party tests run several phones, each in its own browser context (its own
 * storage, like a real phone). BroadcastChannel does not cross contexts, so a
 * bridge relays it: each page's BroadcastChannel is replaced by one that posts
 * through Playwright, which hands the message to every other page of the
 * party. The flag also makes the app pick its test transport over the relay.
 */

/** Runs in each page before the app: the test flag and the bridged BroadcastChannel. */
function bridgedChannel(flag: string) {
  type Channel = EventTarget & { name: string; id: string }
  const channels = new Set<Channel>()
  const relay = (name: string, json: string, from: string) =>
    (window as unknown as { __partyRelay: (name: string, json: string, from: string) => void }).__partyRelay(
      name,
      json,
      from,
    )
  ;(window as unknown as Record<string, unknown>)[flag] = true
  ;(window as unknown as Record<string, unknown>).__partyDeliver = (name: string, json: string, from: string) => {
    channels.forEach((channel) => {
      if (channel.name === name && channel.id !== from)
        channel.dispatchEvent(new MessageEvent('message', { data: JSON.parse(json) }))
    })
  }
  class BridgedChannel extends EventTarget {
    readonly id = crypto.randomUUID()
    constructor(readonly name: string) {
      super()
      channels.add(this)
    }
    postMessage(data: unknown) {
      if (channels.has(this)) relay(this.name, JSON.stringify(data), this.id)
    }
    close() {
      channels.delete(this)
    }
  }
  ;(window as unknown as Record<string, unknown>).BroadcastChannel = BridgedChannel
}

/** Must match TEST_TRANSPORT_FLAG in src/infrastructure/party/app-transport.ts. */
const FLAG = '__dartCounterTestTransport'

/** The phones of one party, linked by the bridge. */
function partyNetwork(browser: Browser, device: Device, baseURL: string | undefined) {
  const contexts: BrowserContext[] = []
  /** Each page's deliveries in order, one after the other. */
  const queues = new WeakMap<Page, Promise<unknown>>()

  async function link(context: BrowserContext) {
    contexts.push(context)
    await context.exposeFunction('__partyRelay', (name: string, json: string, from: string) => {
      for (const page of contexts.flatMap((c) => c.pages())) {
        const delivered = (queues.get(page) ?? Promise.resolve())
          .then(() =>
            page.evaluate(
              ([n, j, f]) =>
                (window as unknown as { __partyDeliver: (n: string, j: string, f: string) => void }).__partyDeliver(
                  n,
                  j,
                  f,
                ),
              [name, json, from] as const,
            ),
          )
          .catch(() => {})
        queues.set(page, delivered)
      }
    })
    await context.addInitScript(bridgedChannel, FLAG)
  }

  return {
    /** Links the test's own context, e.g. the host's phone. */
    link,
    /** A new phone of the party, with its own storage; `options` e.g. for its locale. */
    async phone(options: BrowserContextOptions = {}): Promise<Page> {
      const context = await browser.newContext({ ...browserDefaults, ...emulate(device), baseURL, ...options })
      await link(context)
      return context.newPage()
    },
    close: () => Promise.all(contexts.slice(1).map((c) => c.close())),
  }
}

/** The test API for party specs: `network` links the test's own page (the host) and opens guests' phones. */
export const test = base.extend<{ network: ReturnType<typeof partyNetwork> }>({
  network: async ({ browser, device, context, baseURL }, use) => {
    const network = partyNetwork(browser, device, baseURL)
    await network.link(context)
    await use(network)
    await network.close()
  },
})

/** Hosts a party from setup: returns its room code. */
export async function hostParty(page: Page, name?: string) {
  await page.goto('/')
  await page.getByRole('button', { name: 'Host a party' }).click()
  const code = hostLobby(page).code
  await expect(code).toHaveText(/^[A-Z2-9]{6}$/)
  if (name !== undefined) await hostLobby(page).adminName.fill(name)
  return (await code.textContent())!
}

/** The host's lobby. */
export function hostLobby(page: Page) {
  const players = page.getByRole('list', { name: 'Players' })
  return {
    code: page.getByRole('status', { name: 'Room code' }),
    adminName: page.getByRole('textbox', { name: 'Your name' }),
    players: players.getByRole('listitem'),
    player: (name: string) => players.getByRole('listitem').filter({ hasText: name }),
    newPlayer: page.getByRole('textbox', { name: 'New player' }),
    add: page.getByRole('button', { name: 'Add', exact: true }),
    teams: page.getByText('Teams', { exact: true }),
  }
}

/** The admin starts the match from the lobby. */
export async function startPartyMatch(page: Page) {
  await page.getByRole('button', { name: 'Start the match' }).click()
}

/** What a party adds to the match screen on a guest's phone. */
export function partyMatch(page: Page) {
  return {
    yourTurn: page.getByText('Your turn', { exact: true }),
    watching: page.getByText(/You're watching/),
    sound: page.getByRole('button', { name: 'Sound on this phone' }),
    /** On a guest's phone, while the host is away. */
    waitingForHost: page.getByText('Waiting for host…', { exact: true }),
    /** On the host's phone: the guests whose phone is disconnected. */
    offline: page.getByRole('status').filter({ hasText: /^Offline:/ }),
  }
}

/** Joins the party `code` from a guest's phone, through the invite link. */
export async function joinParty(page: Page, code: string, name: string) {
  await page.goto(`/#/join/${code}`)
  await page.getByRole('textbox', { name: 'Your name' }).fill(name)
  await page.getByRole('button', { name: 'Join', exact: true }).click()
}

/** Hosts a party as Max, has each guest join on their own phone, and starts the match from the lobby (X01 501 by default). */
export async function playParty(
  page: Page,
  network: { phone(): Promise<Page> },
  guests: string[],
  { teams = false } = {},
) {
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
export const key = (page: Page, segment: number) =>
  matchScreen(page).keypad.getByRole('button', { name: String(segment), exact: true })

/** Enters singles on a phone's keypad. */
export async function enter(page: Page, ...segments: number[]) {
  for (const segment of segments) await key(page, segment).click()
}

/** The admin's controls on the host's match screen, under "Manage the party". */
export function adminPanel(page: Page) {
  const players = page.getByRole('list', { name: 'Players' })
  return {
    open: () => page.getByText('Manage the party', { exact: true }).click(),
    player: (name: string) => players.getByRole('listitem').filter({ hasText: name }),
    /** Removes a guest's phone, through the confirm dialog. */
    async remove(name: string) {
      await players.getByRole('button', { name: `Remove ${name}` }).click()
      await page
        .getByRole('dialog', { name: `Remove ${name} from the party?` })
        .getByRole('button', { name: `Remove ${name}` })
        .click()
    },
    /** Ends the match, through the confirm dialog: the party goes back to the lobby. */
    async endMatch() {
      await page.getByRole('button', { name: 'End the match' }).click()
      await page.getByRole('dialog', { name: 'End the match?' }).getByRole('button', { name: 'End the match' }).click()
    },
  }
}
