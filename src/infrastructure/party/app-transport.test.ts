import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { startLocalRelay } from '../../../relay/test/local-relay'
import type { PartyStore } from '../../application/party/party-store'
import { drawRoomCode } from '../../application/party/room-code'
import { isTransportError, type GuestLink, type HostLink } from '../../application/party/transport'
import { createAppTransport, TEST_TRANSPORT_FLAG } from './app-transport'
import { createLocalPartyStore } from './local-party-store'

let relay: Awaited<ReturnType<typeof startLocalRelay>>
beforeAll(async () => {
  relay = await startLocalRelay()
}, 30_000)
afterAll(() => relay.stop())

const open: (HostLink | GuestLink)[] = []
const track = <L extends HostLink | GuestLink>(link: L) => (open.push(link), link)
afterEach(() => open.splice(0).forEach((link) => link.close()))

/** A phone's storage, kept over reloads. */
function memoryStorage() {
  const items = new Map<string, string>()
  return { getItem: (k: string) => items.get(k) ?? null, setItem: (k: string, v: string) => void items.set(k, v) }
}

/** The app as it starts on a phone: its transport over the relay, and its party store. */
const app = (store: PartyStore) => createAppTransport({ relayUrl: relay.url, store, scope: {} })

describe("the app's party transport", () => {
  it('runs parties over the relay', async () => {
    const code = drawRoomCode()
    const host = track(await app(createLocalPartyStore(memoryStorage())).host(code))
    const peers: string[] = []
    host.onConnect((peer) => peers.push(peer))
    track(await app(createLocalPartyStore(memoryStorage())).join(code))
    await vi.waitFor(() => expect(peers).toHaveLength(1))
  })

  it("takes the host's room back after a reload, with the secret kept in its party store", async () => {
    const code = drawRoomCode()
    const phone = memoryStorage()
    track(await app(createLocalPartyStore(phone)).host(code))

    const reloaded = track(await app(createLocalPartyStore(phone)).host(code, { reclaim: true }))
    expect(reloaded.code).toBe(code)
    // Another phone, without the secret, can't.
    await expect(app(createLocalPartyStore(memoryStorage())).host(code, { reclaim: true })).rejects.toSatisfy(
      (e: unknown) => isTransportError(e, 'roomTaken'),
    )
  })

  it('says parties are unavailable in a build that has no relay', async () => {
    const transport = createAppTransport({ relayUrl: null, store: createLocalPartyStore(memoryStorage()), scope: {} })
    const unavailable = (e: unknown) => isTransportError(e, 'unavailable')
    await expect(transport.host(drawRoomCode())).rejects.toSatisfy(unavailable)
    await expect(transport.join(drawRoomCode())).rejects.toSatisfy(unavailable)
  })

  it('uses the fake transport the browser tests ask for, never the relay', async () => {
    const transport = createAppTransport({
      relayUrl: 'ws://relay.invalid',
      store: createLocalPartyStore(memoryStorage()),
      scope: { [TEST_TRANSPORT_FLAG]: true },
    })
    const host = track(await transport.host(drawRoomCode()))
    expect(host.code).toMatch(/^[A-Z2-9]{6}$/)
  })
})
