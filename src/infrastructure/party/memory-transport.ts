import {
  transportError,
  type GuestLink,
  type HostLink,
  type PartyTransport,
  type PeerId,
} from '../../application/party/transport'
import { listeners } from './listeners'

/** Delivers later, like a network would, and as a copy, so no end shares objects with the other. */
const later = (deliver: () => void) => queueMicrotask(deliver)
const copy = <T>(message: T): T => structuredClone(message)

interface Room {
  connect(guest: { receive(message: unknown): void; drop(): void }): { send(message: unknown): void; leave(): void }
}

/**
 * An in-process network: every host and guest made from the same hub can
 * reach each other. For unit tests, and for several devices in one page.
 */
export function createMemoryTransport(): PartyTransport {
  const rooms = new Map<string, Room>()
  let nextPeer = 0

  async function host(code: string): Promise<HostLink> {
    if (rooms.has(code)) throw transportError('roomTaken')
    const guests = new Map<PeerId, { receive(message: unknown): void; drop(): void }>()
    const connected = listeners<[PeerId]>()
    const received = listeners<[PeerId, unknown]>()
    const left = listeners<[PeerId]>()

    const drop = (peer: PeerId) => {
      const guest = guests.get(peer)
      if (!guest) return
      guests.delete(peer)
      later(() => (guest.drop(), left.emit(peer)))
    }

    const room: Room = {
      connect(guest) {
        const peer = `peer-${++nextPeer}`
        guests.set(peer, guest)
        later(() => connected.emit(peer))
        return {
          send: (message) => guests.has(peer) && later(() => received.emit(peer, copy(message))),
          leave: () => guests.delete(peer) && later(() => left.emit(peer)),
        }
      },
    }
    rooms.set(code, room)

    return {
      code,
      send: (peer, message) => {
        const guest = guests.get(peer)
        if (guest) later(() => guest.receive(copy(message)))
      },
      onConnect: connected.add,
      onMessage: received.add,
      onDisconnect: left.add,
      // A room in memory is never lost: no other host can take it back.
      onLost: () => () => {},
      disconnect: drop,
      close: () => {
        if (rooms.get(code) === room) rooms.delete(code)
        ;[...guests.keys()].forEach(drop)
      },
    }
  }

  async function join(code: string): Promise<GuestLink> {
    const room = rooms.get(code)
    if (!room) throw transportError('unreachable')
    const received = listeners<[unknown]>()
    const dropped = listeners<[]>()
    let open = true
    const connection = room.connect({
      receive: (message) => open && received.emit(message),
      drop: () => {
        if (!open) return
        open = false
        dropped.emit()
      },
    })
    return {
      send: (message) => open && connection.send(message),
      onMessage: received.add,
      onDisconnect: dropped.add,
      close: () => {
        if (!open) return
        open = false
        connection.leave()
      },
    }
  }

  return { host, join }
}
