import { transportError, type GuestLink, type HostLink, type PartyTransport, type PeerId } from '../../application/party/transport'
import { listeners } from './listeners'

/** What goes over a room's channel. Every end of the room hears every frame and keeps those addressed to it. */
type Frame =
  | { kind: 'probe'; from: string }
  | { kind: 'taken'; to: string }
  | { kind: 'connect'; from: PeerId }
  | { kind: 'accept'; to: PeerId }
  | { kind: 'leave'; from: PeerId }
  | { kind: 'drop'; to: PeerId }
  | { kind: 'toHost'; from: PeerId; payload: unknown }
  | { kind: 'toGuest'; to: PeerId; payload: unknown }

interface Options {
  /** Keeps separate apps (or tests) on the same origin apart. */
  namespace?: string
  /** How long, in ms, a host waits to hear the code is taken, and a guest waits for the host to answer. */
  timeout?: number
}

/** A room's channel, typed with its frames. */
function channelOf(name: string) {
  const channel = new BroadcastChannel(name)
  return {
    post: (frame: Frame) => channel.postMessage(frame),
    listen: (handle: (frame: Frame) => void) => channel.addEventListener('message', (event) => handle((event as MessageEvent<Frame>).data)),
    close: () => channel.close(),
  }
}

/** Resolves once `answered` sees a matching frame, or with false after `timeout` ms. */
function waitFor(channel: ReturnType<typeof channelOf>, answered: (frame: Frame) => boolean, timeout: number): Promise<boolean> {
  return new Promise((resolve) => {
    let done = false
    const finish = (result: boolean) => {
      if (!done) (done = true), resolve(result)
    }
    channel.listen((frame) => answered(frame) && finish(true))
    setTimeout(() => finish(false), timeout)
  })
}

/**
 * A party between tabs or pages of one browser profile (or one Node process),
 * over BroadcastChannel. A fake for tests and local demos: it does not cross
 * browser profiles or devices.
 */
export function createBroadcastChannelTransport({ namespace = 'dart-counter-party', timeout = 200 }: Options = {}): PartyTransport {
  const nameOf = (code: string) => `${namespace}:${code}`

  async function host(code: string): Promise<HostLink> {
    const channel = channelOf(nameOf(code))
    const me = crypto.randomUUID()
    channel.post({ kind: 'probe', from: me })
    if (await waitFor(channel, (frame) => frame.kind === 'taken' && frame.to === me, timeout)) {
      channel.close()
      throw transportError('roomTaken')
    }

    const guests = new Set<PeerId>()
    const connected = listeners<[PeerId]>()
    const received = listeners<[PeerId, unknown]>()
    const left = listeners<[PeerId]>()
    let open = true

    const forget = (peer: PeerId) => guests.delete(peer) && left.emit(peer)
    const drop = (peer: PeerId) => {
      if (!guests.has(peer)) return
      channel.post({ kind: 'drop', to: peer })
      forget(peer)
    }

    channel.listen((frame) => {
      if (!open) return
      if (frame.kind === 'probe') channel.post({ kind: 'taken', to: frame.from })
      else if (frame.kind === 'connect') {
        guests.add(frame.from)
        channel.post({ kind: 'accept', to: frame.from })
        connected.emit(frame.from)
      } else if (frame.kind === 'leave') forget(frame.from)
      else if (frame.kind === 'toHost' && guests.has(frame.from)) received.emit(frame.from, frame.payload)
    })

    return {
      code,
      send: (peer, payload) => open && guests.has(peer) && channel.post({ kind: 'toGuest', to: peer, payload }),
      onConnect: connected.add,
      onMessage: received.add,
      onDisconnect: left.add,
      disconnect: drop,
      close: () => {
        if (!open) return
        ;[...guests].forEach(drop)
        open = false
        channel.close()
      },
    }
  }

  async function join(code: string): Promise<GuestLink> {
    const channel = channelOf(nameOf(code))
    const me = crypto.randomUUID()
    const received = listeners<[unknown]>()
    const dropped = listeners<[]>()
    let open = true
    const end = () => {
      open = false
      channel.close()
    }

    channel.listen((frame) => {
      if (!open) return
      if (frame.kind === 'toGuest' && frame.to === me) received.emit(frame.payload)
      else if (frame.kind === 'drop' && frame.to === me) end(), dropped.emit()
    })
    channel.post({ kind: 'connect', from: me })
    if (!(await waitFor(channel, (frame) => frame.kind === 'accept' && frame.to === me, timeout))) {
      end()
      throw transportError('unreachable')
    }

    return {
      send: (payload) => open && channel.post({ kind: 'toHost', from: me, payload }),
      onMessage: received.add,
      onDisconnect: dropped.add,
      close: () => {
        if (!open) return
        channel.post({ kind: 'leave', from: me })
        end()
      },
    }
  }

  return { host, join }
}
