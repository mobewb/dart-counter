import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { unstable_readConfig } from 'wrangler'
import { startLocalRelay, TEST_KEEPALIVE_MS, TEST_LIMITS } from '../../../relay/test/local-relay'
import { MAX_PLAYERS, startMatch } from '../../application/match-setup'
import { toWire, type HostMessage } from '../../application/party/protocol'
import type { PartyStore } from '../../application/party/party-store'
import { drawRoomCode } from '../../application/party/room-code'
import {
  isTransportError,
  type GuestLink,
  type HostLink,
  type TransportFailure,
} from '../../application/party/transport'
import { createLocalPartyStore } from './local-party-store'
import { createWebSocketTransport } from './websocket-transport'

let relay: Awaited<ReturnType<typeof startLocalRelay>>
beforeAll(async () => {
  relay = await startLocalRelay()
}, 30_000)
afterAll(() => relay.stop())

const open: (HostLink | GuestLink | WebSocket)[] = []
const track = <L extends HostLink | GuestLink | WebSocket>(link: L) => (open.push(link), link)
afterEach(() => open.splice(0).forEach((link) => link.close()))

/** A device: its own transport, and the store where it keeps its room secret over reloads. */
function device(store: PartyStore = phoneStore(), socket?: (url: string) => WebSocket) {
  return createWebSocketTransport({ url: relay.url, timeout: 2_000, store, keepalive: TEST_KEEPALIVE_MS, socket })
}

/** A device whose connections the test can cut, as a network blip would. */
function flakyDevice() {
  const sockets: WebSocket[] = []
  const store = phoneStore()
  const transport = device(store, (url) => track(sockets[sockets.push(new WebSocket(url)) - 1]!))
  return { transport, cut: () => sockets.at(-1)!.close(), sockets, store }
}

/** A phone's party store, where it keeps its room secret over reloads. */
function phoneStore(): PartyStore {
  const items = new Map<string, string>()
  return createLocalPartyStore({ getItem: (k) => items.get(k) ?? null, setItem: (k, v) => void items.set(k, v) })
}

/** A host straight on the relay's wire, whose connection the test can drop as a dying phone would. */
async function rawHost(code: string): Promise<{ socket: WebSocket; secret: string }> {
  const socket = track(new WebSocket(`${relay.url}/rooms/${code}/host`))
  const first = await new Promise<{ t: string; secret: string }>((resolve) =>
    socket.addEventListener('message', (event) => resolve(JSON.parse(event.data as string)), { once: true }),
  )
  expect(first.t).toBe('opened')
  return { socket, secret: first.secret }
}

/** A guest straight on the relay's wire that never pings, as a phone gone to sleep. */
async function rawGuest(code: string): Promise<WebSocket> {
  const socket = track(new WebSocket(`${relay.url}/rooms/${code}/guest`))
  await new Promise((resolve) => socket.addEventListener('message', resolve, { once: true }))
  return socket
}

const isFailure = (failure: TransportFailure) => (e: unknown) => isTransportError(e, failure)

describe('the WebSocket party transport over the relay', () => {
  it('lets a dropped host take its room back with the room secret', async () => {
    const code = drawRoomCode()
    const { socket, secret } = await rawHost(code)
    socket.close()
    const store = phoneStore()
    store.saveRoomSecret(code, secret)

    const host = track(await device(store).host(code, { reclaim: true }))
    expect(host.code).toBe(code)
    const peers: string[] = []
    host.onConnect((peer) => peers.push(peer))
    track(await device().join(code))
    await vi.waitFor(() => expect(peers).toHaveLength(1))
  })

  it('takes the room back from a host connection the relay still thinks alive, as after a reload', async () => {
    const code = drawRoomCode()
    const before = device()
    track(await before.host(code))
    const guest = track(await device().join(code))
    const dropped: unknown[] = []
    guest.onDisconnect(() => dropped.push('guest'))

    const reloaded = track(await before.host(code, { reclaim: true }))
    expect(reloaded.code).toBe(code)
    // Its guests come back to it, as they do whenever the host drops.
    await vi.waitFor(() => expect(dropped).toEqual(['guest']))
  })

  it('refuses the code to another host while the room waits for its own, and frees it after the grace period', async () => {
    const code = drawRoomCode()
    const { socket } = await rawHost(code)
    const guest = track(await device().join(code))
    const hostGone = new Promise((resolve) => guest.onDisconnect(() => resolve(undefined)))
    socket.close()
    await hostGone

    await expect(device().host(code)).rejects.toSatisfy(isFailure('roomTaken'))
    await expect(device().host(code, { reclaim: true })).rejects.toSatisfy(isFailure('roomTaken'))
    await new Promise((resolve) => setTimeout(resolve, TEST_LIMITS.GRACE_MS + 100))
    track(await device().host(code))
  })

  it('tells guests when the host drops, and lets no one in until it is back', async () => {
    const code = drawRoomCode()
    const { socket } = await rawHost(code)
    const ann = track(await device().join(code))
    const bob = track(await device().join(code))
    const dropped: string[] = []
    ann.onDisconnect(() => dropped.push('Ann'))
    bob.onDisconnect(() => dropped.push('Bob'))

    socket.close()
    await vi.waitFor(() => expect(dropped.sort()).toEqual(['Ann', 'Bob']))
    await expect(device().join(code)).rejects.toSatisfy(isFailure('unreachable'))
  })

  it('refuses a message too big to forward, and forwards the next one', async () => {
    const code = drawRoomCode()
    const host = track(await device().host(code))
    const peers: string[] = []
    host.onConnect((peer) => peers.push(peer))
    const fromGuest: unknown[] = []
    host.onMessage((_, message) => fromGuest.push(message))
    const guest = track(await device().join(code))
    const fromHost: unknown[] = []
    guest.onMessage((message) => fromHost.push(message))
    await vi.waitFor(() => expect(peers).toHaveLength(1))

    const tooBig = 'x'.repeat(TEST_LIMITS.MAX_MESSAGE_BYTES)
    guest.send(tooBig)
    guest.send('small')
    host.send(peers[0]!, tooBig)
    host.send(peers[0]!, 'small')
    await vi.waitFor(() => expect(fromGuest).toEqual(['small']))
    await vi.waitFor(() => expect(fromHost).toEqual(['small']))
  })

  it('warns when the relay refuses a message too big to forward', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      const code = drawRoomCode()
      const host = track(await device().host(code))
      const peers: string[] = []
      host.onConnect((peer) => peers.push(peer))
      const guest = track(await device().join(code))
      await vi.waitFor(() => expect(peers).toHaveLength(1))

      host.send(peers[0]!, 'x'.repeat(TEST_LIMITS.MAX_MESSAGE_BYTES))
      await vi.waitFor(() => expect(warn).toHaveBeenCalledOnce())
      guest.send('x'.repeat(TEST_LIMITS.MAX_MESSAGE_BYTES))
      await vi.waitFor(() => expect(warn).toHaveBeenCalledTimes(2))
    } finally {
      warn.mockRestore()
    }
  })

  it("refuses a guest beyond the room's cap, and lets one in once a place is free", async () => {
    const code = drawRoomCode()
    track(await device().host(code))
    const guests = await Promise.all(Array.from({ length: TEST_LIMITS.MAX_GUESTS }, () => device().join(code)))
    guests.forEach(track)

    await expect(device().join(code)).rejects.toSatisfy(isFailure('roomFull'))
    guests[0]!.close()
    await vi.waitFor(async () => track(await device().join(code)))
  })
  it('notices a guest gone silent, as a phone asleep, and tells the host', async () => {
    const code = drawRoomCode()
    const host = track(await device().host(code))
    const peers: string[] = []
    const left: string[] = []
    host.onConnect((peer) => peers.push(peer))
    host.onDisconnect((peer) => left.push(peer))
    const awake = track(await device().join(code))
    await rawGuest(code)
    await vi.waitFor(() => expect(peers).toHaveLength(2))

    await vi.waitFor(() => expect(left).toHaveLength(1), { timeout: TEST_LIMITS.STALE_MS * 3 })
    // The guest that pings stays in.
    await new Promise((resolve) => setTimeout(resolve, TEST_LIMITS.STALE_MS * 1.5))
    expect(left).toHaveLength(1)
    const heard: unknown[] = []
    awake.onMessage((message) => heard.push(message))
    host.send(
      peers.find((peer) => !left.includes(peer))!,
      'still here',
    )
    await vi.waitFor(() => expect(heard).toEqual(['still here']))
  }, 10_000)
  it('notices a host gone silent, tells its guests, and keeps the room for it', async () => {
    const code = drawRoomCode()
    const { secret } = await rawHost(code)
    const guest = track(await device().join(code))
    const hostGone = new Promise((resolve) => guest.onDisconnect(() => resolve(undefined)))

    await hostGone
    await expect(device().host(code)).rejects.toSatisfy(isFailure('roomTaken'))
    const store = phoneStore()
    store.saveRoomSecret(code, secret)
    track(await device(store).host(code, { reclaim: true }))
  })
  it('reconnects a host whose connection dropped, under the same code, and its guests come back to it', async () => {
    const code = drawRoomCode()
    const flaky = flakyDevice()
    const host = track(await flaky.transport.host(code))
    const peers: string[] = []
    host.onConnect((peer) => peers.push(peer))
    const left: string[] = []
    host.onDisconnect((peer) => left.push(peer))
    const before = track(await device().join(code))
    const hostGone = new Promise((resolve) => before.onDisconnect(() => resolve(undefined)))
    await vi.waitFor(() => expect(peers).toHaveLength(1))

    flaky.cut()
    await hostGone
    await vi.waitFor(() => expect(left).toEqual(peers))
    const after = await vi.waitFor(async () => track(await device().join(code)), { timeout: 3_000 })
    await vi.waitFor(() => expect(peers).toHaveLength(2))
    const heard: unknown[] = []
    after.onMessage((message) => heard.push(message))
    host.send(peers[1]!, 'welcome back')
    await vi.waitFor(() => expect(heard).toEqual(['welcome back']))
  })

  it('takes its room back after a reload even when the answer to an earlier try was lost', async () => {
    const code = drawRoomCode()
    const store = phoneStore()
    track(await device(store).host(code))

    /** The reloaded page's first connection never hears that the room opened, as on a network that drops it. */
    let lose = true
    const socket = (url: string) => {
      const next = track(new WebSocket(url))
      if (!lose) return next
      lose = false
      const listen = next.addEventListener.bind(next)
      next.addEventListener = ((type: string, listener: EventListener, options?: AddEventListenerOptions) =>
        listen(
          type,
          (event: Event) => !String((event as MessageEvent).data).includes('"opened"') && listener(event),
          options,
        )) as WebSocket['addEventListener']
      return next
    }
    const reloaded = createWebSocketTransport({
      url: relay.url,
      timeout: 300,
      store,
      keepalive: TEST_KEEPALIVE_MS,
      socket,
    })
    await expect(reloaded.host(code, { reclaim: true })).rejects.toSatisfy(isFailure('unreachable'))

    const host = track(await reloaded.host(code, { reclaim: true }))
    expect(host.code).toBe(code)
  })

  it('tells the host its room is lost when it can no longer take it back', async () => {
    const code = drawRoomCode()
    const flaky = flakyDevice()
    const host = track(await flaky.transport.host(code))
    const lost = vi.fn<() => void>()
    host.onLost(lost)
    // Its secret no longer opens the room, as after the room went to someone else.
    flaky.store.saveRoomSecret(code, 'not the secret')

    flaky.cut()
    await vi.waitFor(() => expect(lost).toHaveBeenCalledOnce())
  })

  it('tells the host its room is lost when another connection took it back', async () => {
    const code = drawRoomCode()
    const store = phoneStore()
    const before = track(await device(store).host(code))
    const lost = vi.fn<() => void>()
    before.onLost(lost)

    track(await device(store).host(code, { reclaim: true }))
    await vi.waitFor(() => expect(lost).toHaveBeenCalledOnce())
  })

  it('stops reconnecting once the host closed the room', async () => {
    const code = drawRoomCode()
    const flaky = flakyDevice()
    const host = await flaky.transport.host(code)
    host.close()
    await new Promise((resolve) => setTimeout(resolve, 300))
    expect(flaky.sockets).toHaveLength(1)
    track(await device().host(code))
  })
})

describe('a relay that cannot be reached', () => {
  it('fails a guest as unreachable when nothing listens at its URL', async () => {
    const dead = createWebSocketTransport({ url: 'ws://127.0.0.1:9', timeout: 5_000, store: phoneStore() })
    await expect(dead.join(drawRoomCode())).rejects.toSatisfy(isFailure('unreachable'))
  })

  it('fails a guest as unreachable once the timeout is over, when the relay never answers', async () => {
    vi.useFakeTimers()
    try {
      /** A connection that never opens, as to a host that swallows packets. */
      const silent = () =>
        Object.assign(new EventTarget(), {
          readyState: WebSocket.CONNECTING,
          close() {},
          send() {},
        }) as unknown as WebSocket
      const dead = createWebSocketTransport({
        url: 'wss://relay.invalid',
        timeout: 10_000,
        store: phoneStore(),
        socket: silent,
      })
      let outcome: unknown
      void dead.join(drawRoomCode()).then(
        (link) => (outcome = link),
        (error: unknown) => (outcome = error),
      )
      await vi.advanceTimersByTimeAsync(9_999)
      expect(outcome).toBeUndefined()
      await vi.advanceTimersByTimeAsync(1)
      expect(outcome).toSatisfy(isFailure('unreachable'))
    } finally {
      vi.useRealTimers()
    }
  })
})

describe("the relay's message limit", () => {
  /**
   * The worst match a party plays, as far as its snapshot goes: the most
   * players, 100 turns each, three darts a turn (a long Cricket or Killer
   * night). Every snapshot carries the whole dart log.
   */
  const longest = (): HostMessage => {
    const names = Array.from({ length: MAX_PLAYERS }, (_, i) => `Player number ${i + 1}`)
    const setup = startMatch({ mode: 'cricket', names, options: {} })
    const darts = Array.from({ length: MAX_PLAYERS * 100 * 3 }, (_, i) => ({
      segment: 15 + (i % 6),
      multiplier: (1 + (i % 3)) as 1 | 2 | 3,
    }))
    return {
      type: 'snapshot',
      snapshot: {
        match: { id: crypto.randomUUID(), setup, darts },
        players: names.map((name) => ({ name, device: 'guest', online: true })),
        you: 0,
      },
    }
  }

  it('forwards the snapshot of the longest match, with room to spare, in every environment', () => {
    // The frame the host sends: the party's message as a string inside the relay's envelope.
    const frame = JSON.stringify({ t: 'send', peer: crypto.randomUUID(), data: JSON.stringify(toWire(longest())) })
    const bytes = new TextEncoder().encode(frame).byteLength
    const config = new URL('../../../relay/wrangler.jsonc', import.meta.url).pathname
    for (const env of [undefined, 'develop']) {
      const { vars } = unstable_readConfig({ config, env })
      expect(Number(vars.MAX_MESSAGE_BYTES)).toBeGreaterThan(bytes * 4)
    }
  })
})
