import {
  isTransportError,
  transportError,
  type GuestLink,
  type HostLink,
  type HostOptions,
  type PartyTransport,
  type PeerId,
  type TransportFailure,
} from '../../application/party/transport'
import { CLOSE, PING, type FromGuest, type FromHost, type ToGuest, type ToHost } from '../../../relay/src/wire'
import { listeners } from './listeners'

/** Where a host keeps the secret of each room it opened, to take the room back after a reload. */
export interface RoomSecrets {
  get(code: string): string | undefined
  set(code: string, secret: string): void
}

interface Options {
  /** The relay's base URL, `ws://` or `wss://`, without a trailing slash. */
  url: string
  /** How long, in ms, to wait for the relay to open a room or let a guest in. */
  timeout?: number
  /** Kept in memory by default: a reloaded page forgets them unless given a store that lasts. */
  secrets?: RoomSecrets
  /**
   * How often, in ms, to ping the relay, which takes a connection silent
   * for its STALE_MS for gone. One that hears nothing back for three pings
   * takes the relay for gone, and closes.
   */
  keepalive?: number
  /** Opens a connection; the browser's WebSocket by default. */
  socket?: (url: string) => WebSocket
}

function memorySecrets(): RoomSecrets {
  const map = new Map<string, string>()
  return {
    get: (code) => map.get(code),
    set: (code, secret) => void map.set(code, secret),
  }
}

const send = <F>(socket: WebSocket, frame: F) =>
  socket.readyState === WebSocket.OPEN && socket.send(JSON.stringify(frame))

/** The relay refused a message too big to forward: the other end never gets it, so the party may stall. */
const warnTooBig = () => console.warn('Party relay: a message was too big to forward and was dropped')

function read<F>(event: MessageEvent): F | undefined {
  try {
    return typeof event.data === 'string' ? (JSON.parse(event.data) as F) : undefined
  } catch {
    return undefined
  }
}

/** Pings the relay every `interval` ms; calls `silent` once nothing came back for three of them. Returns a stop. */
function keepAlive(socket: WebSocket, interval: number, silent: () => void): () => void {
  let heard = Date.now()
  const hear = () => void (heard = Date.now())
  socket.addEventListener('message', hear)
  const timer = setInterval(() => {
    if (Date.now() - heard > interval * 3) silent()
    else if (socket.readyState === WebSocket.OPEN) socket.send(PING)
  }, interval)
  const stop = () => {
    clearInterval(timer)
    socket.removeEventListener('message', hear)
  }
  socket.addEventListener('close', stop)
  return stop
}

/**
 * Waits for the first frame on a WebSocket to the relay. Settles with the
 * socket and that frame, or with why the relay refused, or `unreachable`
 * after `timeout` ms.
 */
function connect<F>(socket: WebSocket, timeout: number): Promise<{ socket: WebSocket; first: F } | TransportFailure> {
  return new Promise((resolve) => {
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
    const onClose = (event: CloseEvent) =>
      settle(event.code === CLOSE.roomTaken ? 'roomTaken' : event.code === CLOSE.roomFull ? 'roomFull' : 'unreachable')
    socket.addEventListener('message', onFirst)
    socket.addEventListener('close', onClose)
    socket.addEventListener('error', () => settle('unreachable'))
  })
}

/** How long a host waits before its `attempt`th try to take its room back: at once, then backing off up to 5 s. */
const backoff = (attempt: number) => (attempt === 0 ? 0 : Math.min(500 * 2 ** (attempt - 1), 5_000))

/**
 * The real party network: every phone holds a WebSocket to our relay (a
 * Cloudflare Worker, see relay/), which forwards messages between a room's
 * host and its guests.
 */
export function createWebSocketTransport({
  url,
  timeout = 10_000,
  secrets = memorySecrets(),
  keepalive = 2_000,
  socket: openSocket = (url) => new WebSocket(url),
}: Options): PartyTransport {
  /** Opens the room `code` on the relay, taking it back with its secret if asked; keeps the secret the relay gives. */
  async function openRoom(code: string, reclaim: boolean): Promise<WebSocket> {
    const keptSecret = reclaim ? secrets.get(code) : undefined
    const query = keptSecret === undefined ? '' : `?secret=${encodeURIComponent(keptSecret)}`
    const outcome = await connect<ToHost>(openSocket(`${url}/rooms/${code}/host${query}`), timeout)
    if (typeof outcome === 'string') throw transportError(outcome)
    if (outcome.first.t !== 'opened') {
      outcome.socket.close()
      throw transportError('unreachable')
    }
    secrets.set(code, outcome.first.secret)
    return outcome.socket
  }

  async function host(code: string, { reclaim = false }: HostOptions = {}): Promise<HostLink> {
    let socket = await openRoom(code, reclaim)
    /** The host closed the room: no more reconnecting. */
    let closed = false

    const guests = new Set<PeerId>()
    const connected = listeners<[PeerId]>()
    const received = listeners<[PeerId, unknown]>()
    const left = listeners<[PeerId]>()
    const roomLost = listeners<[]>()
    const forget = (peer: PeerId) => guests.delete(peer) && left.emit(peer)

    /**
     * The host's connection dropped, as in a network blip or a phone that
     * slept: it takes its room back with the secret, retrying until it is
     * back, the room is someone else's (the host hears it lost) or the host
     * closes it. Its guests then come back to it on their own.
     */
    async function reconnect() {
      for (let attempt = 0; !closed; attempt++) {
        await new Promise((resolve) => setTimeout(resolve, backoff(attempt)))
        if (closed) return
        try {
          const next = await openRoom(code, true)
          if (closed) return void next.close()
          return attach(next)
        } catch (error) {
          if (isTransportError(error, 'roomTaken')) return closed || roomLost.emit()
        }
      }
    }

    function attach(next: WebSocket) {
      socket = next
      let lost = false
      const lose = (reconnecting: boolean) => {
        if (lost) return
        lost = true
        stop()
        next.close()
        // Every guest's connection goes with the host's.
        ;[...guests].forEach(forget)
        if (reconnecting && !closed) void reconnect()
      }
      next.addEventListener('message', (event) => {
        if (lost) return
        const frame = read<ToHost>(event)
        if (frame?.t === 'connect') {
          guests.add(frame.peer)
          connected.emit(frame.peer)
        } else if (frame?.t === 'message' && guests.has(frame.peer)) received.emit(frame.peer, JSON.parse(frame.data))
        else if (frame?.t === 'disconnect') forget(frame.peer)
        else if (frame?.t === 'refused') warnTooBig()
        else if (frame?.t === 'closed') {
          lose(frame.reason === 'stale')
          // Replaced by another connection that took the room back, which is the host now: no reconnecting.
          if (frame.reason === 'replaced') roomLost.emit()
        }
      })
      next.addEventListener('close', () => lose(true))
      const stop = keepAlive(next, keepalive, () => lose(true))
    }
    attach(socket)

    return {
      code,
      send: (peer, message) => send<FromHost>(socket, { t: 'send', peer, data: JSON.stringify(message) }),
      onConnect: connected.add,
      onMessage: received.add,
      onDisconnect: left.add,
      onLost: roomLost.add,
      disconnect: (peer) => {
        if (!guests.has(peer)) return
        send<FromHost>(socket, { t: 'drop', peer })
        forget(peer)
      },
      close: () => {
        closed = true
        send<FromHost>(socket, { t: 'close' })
        socket.close()
      },
    }
  }

  async function join(code: string): Promise<GuestLink> {
    const outcome = await connect<ToGuest>(openSocket(`${url}/rooms/${code}/guest`), timeout)
    if (typeof outcome === 'string') throw transportError(outcome)
    if (outcome.first.t !== 'joined') {
      outcome.socket.close()
      throw transportError('unreachable')
    }
    const { socket } = outcome
    const received = listeners<[unknown]>()
    const dropped = listeners<[]>()
    let open = true

    const end = () => {
      if (!open) return
      open = false
      stop()
      socket.close()
      dropped.emit()
    }
    socket.addEventListener('message', (event) => {
      const frame = read<ToGuest>(event)
      if (open && frame?.t === 'message') received.emit(JSON.parse(frame.data))
      else if (frame?.t === 'closed') end()
      else if (frame?.t === 'refused') warnTooBig()
    })
    socket.addEventListener('close', end)
    const stop = keepAlive(socket, keepalive, end)

    return {
      send: (message) => open && send<FromGuest>(socket, { t: 'send', data: JSON.stringify(message) }),
      onMessage: received.add,
      onDisconnect: dropped.add,
      close: () => {
        open = false
        stop()
        socket.close()
      },
    }
  }

  return { host, join }
}
