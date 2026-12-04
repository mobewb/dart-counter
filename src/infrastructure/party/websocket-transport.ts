import {
  transportError,
  type GuestLink,
  type HostLink,
  type HostOptions,
  type PartyTransport,
  type PeerId,
  type TransportFailure,
} from '../../application/party/transport'
import { CLOSE, type FromGuest, type FromHost, type ToGuest, type ToHost } from '../../../relay/src/wire'
import { listeners } from './listeners'

/** Where a host keeps the secret of each room it opened, to take the room back after a reload. */
export interface RoomSecrets {
  get(code: string): string | undefined
  set(code: string, secret: string): void
  delete(code: string): void
}

interface Options {
  /** The relay's base URL, `ws://` or `wss://`, without a trailing slash. */
  url: string
  /** How long, in ms, to wait for the relay to open a room or let a guest in. */
  timeout?: number
  /** Kept in memory by default: a reloaded page forgets them unless given a store that lasts. */
  secrets?: RoomSecrets
}

function memorySecrets(): RoomSecrets {
  const map = new Map<string, string>()
  return {
    get: (code) => map.get(code),
    set: (code, secret) => void map.set(code, secret),
    delete: (code) => void map.delete(code),
  }
}

const send = <F>(socket: WebSocket, frame: F) =>
  socket.readyState === WebSocket.OPEN && socket.send(JSON.stringify(frame))

function read<F>(event: MessageEvent): F | undefined {
  try {
    return typeof event.data === 'string' ? (JSON.parse(event.data) as F) : undefined
  } catch {
    return undefined
  }
}

/**
 * Opens a WebSocket to the relay and waits for its first frame. Settles with
 * the socket and that frame, or with why the relay refused, or `unreachable`
 * after `timeout` ms.
 */
function connect<F>(url: string, timeout: number): Promise<{ socket: WebSocket; first: F } | TransportFailure> {
  return new Promise((resolve) => {
    const socket = new WebSocket(url)
    let done = false
    const settle = (outcome: { socket: WebSocket; first: F } | TransportFailure) => {
      if (done) return
      done = true
      clearTimeout(timer)
      socket.removeEventListener('message', onFirst)
      socket.removeEventListener('close', onClose)
      if (typeof outcome === 'string') socket.close()
      resolve(outcome)
    }
    const timer = setTimeout(() => settle('unreachable'), timeout)
    const onFirst = (event: MessageEvent) => {
      const first = read<F>(event)
      settle(first ? { socket, first } : 'unreachable')
    }
    const onClose = (event: CloseEvent) => settle(event.code === CLOSE.roomTaken ? 'roomTaken' : 'unreachable')
    socket.addEventListener('message', onFirst)
    socket.addEventListener('close', onClose)
    socket.addEventListener('error', () => settle('unreachable'))
  })
}

/**
 * The real party network: every phone holds a WebSocket to our relay (a
 * Cloudflare Worker, see relay/), which forwards messages between a room's
 * host and its guests.
 */
export function createWebSocketTransport({
  url,
  timeout = 10_000,
  secrets = memorySecrets(),
}: Options): PartyTransport {
  async function host(code: string, { reclaim = false }: HostOptions = {}): Promise<HostLink> {
    const secret = reclaim ? secrets.get(code) : undefined
    const query = secret === undefined ? '' : `?secret=${encodeURIComponent(secret)}`
    const outcome = await connect<ToHost>(`${url}/rooms/${code}/host${query}`, timeout)
    if (typeof outcome === 'string') throw transportError(outcome)
    const { socket, first } = outcome
    if (first.t !== 'opened') {
      socket.close()
      throw transportError('unreachable')
    }
    secrets.set(code, first.secret)

    const guests = new Set<PeerId>()
    const connected = listeners<[PeerId]>()
    const received = listeners<[PeerId, unknown]>()
    const left = listeners<[PeerId]>()
    const forget = (peer: PeerId) => guests.delete(peer) && left.emit(peer)

    socket.addEventListener('message', (event) => {
      const frame = read<ToHost>(event)
      if (frame?.t === 'connect') {
        guests.add(frame.peer)
        connected.emit(frame.peer)
      } else if (frame?.t === 'message' && guests.has(frame.peer)) received.emit(frame.peer, JSON.parse(frame.data))
      else if (frame?.t === 'disconnect') forget(frame.peer)
      else if (frame?.t === 'closed') socket.close()
    })
    // Every guest's connection goes with the host's.
    socket.addEventListener('close', () => [...guests].forEach(forget))

    return {
      code,
      send: (peer, message) => send<FromHost>(socket, { t: 'send', peer, data: JSON.stringify(message) }),
      onConnect: connected.add,
      onMessage: received.add,
      onDisconnect: left.add,
      disconnect: (peer) => {
        if (!guests.has(peer)) return
        send<FromHost>(socket, { t: 'drop', peer })
        forget(peer)
      },
      close: () => {
        send<FromHost>(socket, { t: 'close' })
        socket.close()
        secrets.delete(code)
      },
    }
  }

  async function join(code: string): Promise<GuestLink> {
    const outcome = await connect<ToGuest>(`${url}/rooms/${code}/guest`, timeout)
    if (typeof outcome === 'string' || outcome.first.t !== 'joined') {
      if (typeof outcome !== 'string') outcome.socket.close()
      throw transportError('unreachable')
    }
    const { socket } = outcome
    const received = listeners<[unknown]>()
    const dropped = listeners<[]>()
    let open = true

    const end = () => {
      if (!open) return
      open = false
      socket.close()
      dropped.emit()
    }
    socket.addEventListener('message', (event) => {
      const frame = read<ToGuest>(event)
      if (open && frame?.t === 'message') received.emit(JSON.parse(frame.data))
      else if (frame?.t === 'closed') end()
    })
    socket.addEventListener('close', end)

    return {
      send: (message) => open && send<FromGuest>(socket, { t: 'send', data: JSON.stringify(message) }),
      onMessage: received.add,
      onDisconnect: dropped.add,
      close: () => {
        open = false
        socket.close()
      },
    }
  }

  return { host, join }
}
