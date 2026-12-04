import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { startLocalRelay, TEST_KEEPALIVE_MS } from '../../../relay/test/local-relay'
import { drawRoomCode } from '../../application/party/room-code'
import { isTransportError, type GuestLink, type HostLink, type PartyTransport } from '../../application/party/transport'
import { createBroadcastChannelTransport } from './broadcast-channel-transport'
import { createLocalPartyStore } from './local-party-store'
import { createMemoryTransport } from './memory-transport'
import { createWebSocketTransport } from './websocket-transport'

/** A device's party store, where a host keeps its room secret. */
function phoneStore() {
  const items = new Map<string, string>()
  return createLocalPartyStore({ getItem: (k) => items.get(k) ?? null, setItem: (k, v) => void items.set(k, v) })
}

/** A network: every device made from it can reach the others, and no one else. */
type Network = () => PartyTransport

/** The relay Worker, run locally for the WebSocket adapter. */
let relay: Awaited<ReturnType<typeof startLocalRelay>>
beforeAll(async () => {
  relay = await startLocalRelay()
}, 30_000)
afterAll(() => relay.stop())

/**
 * Keeps one network's rooms apart from every other's on the shared relay:
 * each code the tests use stands for a fresh code of its own on the relay.
 */
function isolated(transport: PartyTransport, codes: Map<string, string>): PartyTransport {
  const onRelay = (code: string) => codes.get(code) ?? (codes.set(code, drawRoomCode()), codes.get(code)!)
  return {
    host: async (code, options) => ({ ...(await transport.host(onRelay(code), options)), code }),
    join: (code) => transport.join(onRelay(code)),
  }
}

const adapters: [string, () => Network][] = [
  [
    'in-memory hub',
    () => {
      const hub = createMemoryTransport()
      return () => hub
    },
  ],
  [
    'BroadcastChannel',
    () => {
      const namespace = `test-${crypto.randomUUID()}`
      return () => createBroadcastChannelTransport({ namespace, timeout: 50 })
    },
  ],
  [
    'WebSocket relay',
    () => {
      const codes = new Map<string, string>()
      return () =>
        isolated(
          createWebSocketTransport({
            url: relay.url,
            timeout: 2_000,
            keepalive: TEST_KEEPALIVE_MS,
            store: phoneStore(),
          }),
          codes,
        )
    },
  ],
]

/** Collects what one end receives. */
function inbox<T>(subscribe: (listener: (value: T) => void) => unknown): T[] {
  const received: T[] = []
  subscribe((value) => received.push(value))
  return received
}

describe.each(adapters)('the %s party transport', (_, network) => {
  const open: (HostLink | GuestLink)[] = []
  const track = <L extends HostLink | GuestLink>(link: L) => (open.push(link), link)
  afterEach(() => open.splice(0).forEach((link) => link.close()))

  async function room(code = 'ABC234') {
    const net = network()
    const host = track(await net().host(code))
    const peers = inbox<string>((l) => host.onConnect(l))
    const join = async () => track(await net().join(code))
    return { net, host, peers, join }
  }

  it('connects a guest to the host, and carries messages both ways', async () => {
    const { host, peers, join } = await room()
    const fromGuests = inbox<[string, unknown]>((l) => host.onMessage((peer, m) => l([peer, m])))
    const guest = await join()
    const fromHost = inbox<unknown>((l) => guest.onMessage(l))
    await vi.waitFor(() => expect(peers).toHaveLength(1))

    guest.send({ hello: 'host' })
    await vi.waitFor(() => expect(fromGuests).toEqual([[peers[0], { hello: 'host' }]]))
    host.send(peers[0]!, { hello: 'guest' })
    await vi.waitFor(() => expect(fromHost).toEqual([{ hello: 'guest' }]))
  })

  it('sends a message to one guest only', async () => {
    const { host, peers, join } = await room()
    const ann = await join()
    const toAnn = inbox<unknown>((l) => ann.onMessage(l))
    await vi.waitFor(() => expect(peers).toHaveLength(1))
    const bob = await join()
    const toBob = inbox<unknown>((l) => bob.onMessage(l))
    await vi.waitFor(() => expect(peers).toHaveLength(2))

    host.send(peers[1]!, 'for Bob')
    await vi.waitFor(() => expect(toBob).toEqual(['for Bob']))
    expect(toAnn).toEqual([])
  })

  it('keeps a room code for one host at a time', async () => {
    const { net, host } = await room('ROOM22')
    await expect(net().host('ROOM22')).rejects.toSatisfy((e) => isTransportError(e, 'roomTaken'))
    host.close()
    track(await net().host('ROOM22'))
  })

  it('fails to join a room no host holds', async () => {
    const net = network()
    await expect(net().join('NOHOST')).rejects.toSatisfy((e) => isTransportError(e, 'unreachable'))
  })

  it('tells the host when a guest leaves', async () => {
    const { host, peers, join } = await room()
    const gone = inbox<string>((l) => host.onDisconnect(l))
    const guest = await join()
    await vi.waitFor(() => expect(peers).toHaveLength(1))
    guest.close()
    await vi.waitFor(() => expect(gone).toEqual(peers))
  })

  it('tells a guest when the host drops them', async () => {
    const { host, peers, join } = await room()
    const gone = inbox<string>((l) => host.onDisconnect(l))
    const guest = await join()
    const dropped = inbox<void>((l) => guest.onDisconnect(l))
    await vi.waitFor(() => expect(peers).toHaveLength(1))
    host.disconnect(peers[0]!)
    await vi.waitFor(() => expect(dropped).toHaveLength(1))
    expect(gone).toEqual(peers)
  })

  it('disconnects every guest when the host ends the room', async () => {
    const { host, peers, join } = await room()
    const ann = await join()
    const bob = await join()
    const dropped = inbox<string>((l) => (ann.onDisconnect(() => l('Ann')), bob.onDisconnect(() => l('Bob'))))
    await vi.waitFor(() => expect(peers).toHaveLength(2))
    host.close()
    await vi.waitFor(() => expect(dropped.sort()).toEqual(['Ann', 'Bob']))
  })
})
