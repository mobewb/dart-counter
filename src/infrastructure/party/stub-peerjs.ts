import type { PeerConstructor, PeerConnection, PeerLike, PeerOptions } from './peerjs-transport'

/**
 * A test double of the PeerJS library: an in-process broker standing in for
 * the PeerJS cloud and WebRTC, so tests never reach the network. It mimics
 * the behaviour the adapter relies on: `unavailable-id` for a held ID,
 * `peer-unavailable` for an unknown one, events delivered asynchronously.
 */

type Handler = (...args: never[]) => void

class Emitter {
  private handlers = new Map<string, Set<Handler>>()
  on(event: string, handler: Handler) {
    const set = this.handlers.get(event) ?? new Set()
    set.add(handler)
    this.handlers.set(event, set)
    return this
  }
  emit(event: string, ...args: unknown[]) {
    this.handlers.get(event)?.forEach((handler) => (handler as (...a: unknown[]) => void)(...args))
  }
}

const later = (deliver: () => void) => queueMicrotask(deliver)
const peerError = (type: string) => Object.assign(new Error(type), { type })

class StubConnection extends Emitter {
  other?: StubConnection
  open = false
  constructor(
    readonly peer: string,
    readonly connectionId: string,
  ) {
    super()
  }
  send(data: unknown) {
    const other = this.other
    if (this.open && other) later(() => other.open && other.emit('data', structuredClone(data)))
  }
  close() {
    for (const end of [this, this.other]) {
      if (end?.open) {
        end.open = false
        later(() => end.emit('close'))
      }
    }
  }
}

export interface StubBroker {
  Peer: PeerConstructor
  /** Lazily "imports" the library, counting the loads. */
  load(): Promise<PeerConstructor>
  loads: number
  /** The options every peer was created with. */
  options: PeerOptions[]
  /** IDs currently held on the broker. */
  ids(): string[]
  /** Holds an ID as a dead host would, until `release`. */
  hold(id: string): void
  release(id: string): void
  /** Hosts with this ID never answer a guest (an unreachable network). */
  ignore(id: string): void
}

export function createStubBroker(): StubBroker {
  const peers = new Map<string, StubPeer | 'held'>()
  const ignored = new Set<string>()
  const options: PeerOptions[] = []
  let next = 0

  class StubPeer extends Emitter implements PeerLike {
    readonly id: string
    private connections = new Set<StubConnection>()
    private destroyed = false
    private registered = false

    constructor(id: string | undefined, peerOptions: PeerOptions) {
      super()
      options.push(peerOptions)
      this.id = id ?? `guest-${++next}`
      later(() => {
        if (this.destroyed) return
        if (peers.has(this.id)) return this.emit('error', peerError('unavailable-id'))
        peers.set(this.id, this)
        this.registered = true
        this.emit('open', this.id)
      })
    }

    connect(hostId: string): PeerConnection {
      const mine = new StubConnection(hostId, `dc_${++next}`)
      // Like PeerJS 1.5: an offer made before the peer is open never reaches the broker.
      if (!this.registered) return mine
      later(() => {
        const host = peers.get(hostId)
        if (host === undefined || host === 'held') return this.emit('error', peerError('peer-unavailable'))
        if (ignored.has(hostId)) return
        const theirs = new StubConnection(this.id, mine.connectionId)
        mine.other = theirs
        theirs.other = mine
        this.connections.add(mine)
        host.connections.add(theirs)
        host.emit('connection', theirs)
        later(() => {
          mine.open = theirs.open = true
          theirs.emit('open')
          mine.emit('open')
        })
      })
      return mine
    }

    reconnect() {}

    destroy() {
      if (this.destroyed) return
      this.destroyed = true
      this.connections.forEach((connection) => connection.close())
      if (peers.get(this.id) === this) peers.delete(this.id)
      later(() => this.emit('close'))
    }
  }

  const Peer = StubPeer as unknown as PeerConstructor
  const broker: StubBroker = {
    Peer,
    loads: 0,
    load: async () => (broker.loads++, Peer),
    options,
    ids: () => [...peers.keys()],
    hold: (id) => void peers.set(id, 'held'),
    release: (id) => void (peers.get(id) === 'held' && peers.delete(id)),
    ignore: (id) => void ignored.add(id),
  }
  return broker
}
