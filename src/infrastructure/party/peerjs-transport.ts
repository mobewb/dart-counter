import {
  transportError,
  type GuestLink,
  type HostLink,
  type HostOptions,
  type PartyTransport,
  type PeerId,
  type TransportFailure,
} from '../../application/party/transport'
import { listeners } from './listeners'

/** The slice of a PeerJS data connection the adapter uses. */
export interface PeerConnection {
  readonly connectionId: string
  send(data: unknown): void
  close(): void
  on(event: 'open' | 'close', listener: () => void): unknown
  on(event: 'data', listener: (data: unknown) => void): unknown
  on(event: 'error', listener: (error: unknown) => void): unknown
  on(event: 'iceStateChanged', listener: (state: string) => void): unknown
}

/** The slice of a PeerJS peer the adapter uses. */
export interface PeerLike {
  connect(id: string, options: { serialization: string; reliable: boolean }): PeerConnection
  destroy(): void
  /** Re-registers the same ID after losing the broker. */
  reconnect(): void
  on(event: 'open', listener: (id: string) => void): unknown
  on(event: 'connection', listener: (connection: PeerConnection) => void): unknown
  on(event: 'disconnected', listener: () => void): unknown
  on(event: 'error', listener: (error: { type?: string }) => void): unknown
}

export interface PeerOptions {
  config?: { iceServers: { urls: string }[] }
  debug?: number
}

export type PeerConstructor = new (id: string | undefined, options: PeerOptions) => PeerLike

/** Free public STUN only: no TURN, so some networks (often 4G to Wi-Fi) can't connect. See ADR-007. */
const PEER_OPTIONS: PeerOptions = { config: { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] }, debug: 0 }
const ID_PREFIX = 'dart-counter-'

interface Options {
  /** Loads the PeerJS library; by default a dynamic import, so it is only fetched when a party starts. */
  loadPeer?: () => Promise<PeerConstructor>
  /** How long, in ms, to wait for the broker, or for the host to answer a guest. */
  timeout?: number
  /** How long, in ms, a reloaded host keeps trying to take its ID back. */
  reclaimFor?: number
  /** How long, in ms, between two tries to take an ID back. */
  retryEvery?: number
}

const importPeer = async () => (await import('peerjs')).Peer
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** Settles with the first outcome, after `timeout` ms with `unreachable`. */
function race<T>(
  timeout: number,
  start: (settle: (outcome: T | TransportFailure) => void) => void,
): Promise<T | TransportFailure> {
  return new Promise((resolve) => {
    let done = false
    const timer = setTimeout(() => settle('unreachable'), timeout)
    function settle(outcome: T | TransportFailure) {
      if (done) return
      done = true
      clearTimeout(timer)
      resolve(outcome)
    }
    start(settle)
  })
}

/**
 * The real party network: WebRTC data channels between phones, brokered by
 * the free PeerJS cloud server. The host registers `dart-counter-<CODE>`;
 * each guest registers a random ID and connects to it.
 */
export function createPeerJsTransport({
  loadPeer = importPeer,
  timeout = 10_000,
  reclaimFor = 10_000,
  retryEvery = 1_000,
}: Options = {}): PartyTransport {
  async function load(): Promise<PeerConstructor> {
    try {
      return await loadPeer()
    } catch {
      throw transportError('unreachable')
    }
  }

  /** Registers `id` on the broker. */
  function register(Peer: PeerConstructor, id: string): Promise<PeerLike | TransportFailure> {
    const peer = new Peer(id, PEER_OPTIONS)
    return race<PeerLike>(timeout, (settle) => {
      peer.on('open', () => settle(peer))
      peer.on('error', (error) => settle(error.type === 'unavailable-id' ? 'roomTaken' : 'unreachable'))
    }).then((outcome) => {
      if (typeof outcome === 'string') peer.destroy()
      return outcome
    })
  }

  async function host(code: string, { reclaim = false }: HostOptions = {}): Promise<HostLink> {
    const Peer = await load()
    const giveUpAt = Date.now() + reclaimFor
    let peer = await register(Peer, ID_PREFIX + code)
    while (peer === 'roomTaken' && reclaim && Date.now() < giveUpAt) {
      await sleep(retryEvery)
      peer = await register(Peer, ID_PREFIX + code)
    }
    if (typeof peer === 'string') throw transportError(peer)
    return hostLink(peer, code)
  }

  function hostLink(peer: PeerLike, code: string): HostLink {
    const guests = new Map<PeerId, PeerConnection>()
    const connected = listeners<[PeerId]>()
    const received = listeners<[PeerId, unknown]>()
    const left = listeners<[PeerId]>()
    let open = true

    const forget = (id: PeerId) => guests.delete(id) && left.emit(id)

    peer.on('connection', (connection) => {
      const id = connection.connectionId
      connection.on('open', () => {
        if (!open) return connection.close()
        guests.set(id, connection)
        connected.emit(id)
      })
      connection.on('data', (data) => guests.has(id) && received.emit(id, data))
      connection.on('close', () => forget(id))
      connection.on('error', () => connection.close())
      connection.on('iceStateChanged', (state) => (state === 'failed' || state === 'closed') && connection.close())
    })
    // Losing the broker keeps the open channels; reconnecting lets new guests in under the same ID.
    peer.on('disconnected', () => open && peer.reconnect())

    return {
      code,
      send: (id, message) => guests.get(id)?.send(message),
      onConnect: connected.add,
      onMessage: received.add,
      onDisconnect: left.add,
      disconnect: (id) => {
        const connection = guests.get(id)
        if (!connection) return
        forget(id)
        connection.close()
      },
      close: () => {
        if (!open) return
        open = false
        guests.forEach((connection) => connection.close())
        guests.clear()
        peer.destroy()
      },
    }
  }

  async function join(code: string): Promise<GuestLink> {
    const Peer = await load()
    const peer = new Peer(undefined, PEER_OPTIONS)
    // PeerJS drops an offer made before the guest's own peer is open on the broker, so connect only once it is.
    const outcome = await race<PeerConnection>(timeout, (settle) => {
      peer.on('error', () => settle('unreachable'))
      peer.on('open', () => {
        const connection = peer.connect(ID_PREFIX + code, { serialization: 'json', reliable: true })
        connection.on('open', () => settle(connection))
        connection.on('error', () => settle('unreachable'))
      })
    })
    if (typeof outcome === 'string') {
      peer.destroy()
      throw transportError(outcome)
    }

    const connection = outcome
    const received = listeners<[unknown]>()
    const dropped = listeners<[]>()
    let open = true
    const end = () => {
      if (!open) return false
      open = false
      peer.destroy()
      return true
    }

    connection.on('data', (data) => open && received.emit(data))
    connection.on('close', () => end() && dropped.emit())
    connection.on('iceStateChanged', (state) => (state === 'failed' || state === 'closed') && end() && dropped.emit())

    return {
      send: (message) => open && connection.send(message),
      onMessage: received.add,
      onDisconnect: dropped.add,
      close: () => {
        if (!open) return
        connection.close()
        end()
      },
    }
  }

  return { host, join }
}
