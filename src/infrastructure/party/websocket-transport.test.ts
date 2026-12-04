import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { startLocalRelay, TEST_LIMITS } from '../../../relay/test/local-relay'
import { drawRoomCode } from '../../application/party/room-code'
import { isTransportError, type GuestLink, type HostLink } from '../../application/party/transport'
import { createWebSocketTransport, type RoomSecrets } from './websocket-transport'

let relay: Awaited<ReturnType<typeof startLocalRelay>>
beforeAll(async () => {
  relay = await startLocalRelay()
}, 30_000)
afterAll(() => relay.stop())

const open: (HostLink | GuestLink | WebSocket)[] = []
const track = <L extends HostLink | GuestLink | WebSocket>(link: L) => (open.push(link), link)
afterEach(() => open.splice(0).forEach((link) => link.close()))

/** A device: its own transport, and the secrets it keeps over reloads. */
function device(secrets: RoomSecrets = storedSecrets()) {
  return createWebSocketTransport({ url: relay.url, timeout: 2_000, secrets })
}

function storedSecrets(): RoomSecrets & { map: Map<string, string> } {
  const map = new Map<string, string>()
  return { map, get: (c) => map.get(c), set: (c, s) => void map.set(c, s), delete: (c) => void map.delete(c) }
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

const isFailure = (failure: 'roomTaken' | 'unreachable') => (e: unknown) => isTransportError(e, failure)

describe('the WebSocket party transport over the relay', () => {
  it('lets a dropped host take its room back with the room secret', async () => {
    const code = drawRoomCode()
    const { socket, secret } = await rawHost(code)
    socket.close()
    const secrets = storedSecrets()
    secrets.set(code, secret)

    const host = track(await device(secrets).host(code, { reclaim: true }))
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

  it("refuses a guest beyond the room's cap, and lets one in once a place is free", async () => {
    const code = drawRoomCode()
    track(await device().host(code))
    const guests = await Promise.all(Array.from({ length: TEST_LIMITS.MAX_GUESTS }, () => device().join(code)))
    guests.forEach(track)

    await expect(device().join(code)).rejects.toSatisfy(isFailure('unreachable'))
    guests[0]!.close()
    await vi.waitFor(async () => track(await device().join(code)))
  })
})
