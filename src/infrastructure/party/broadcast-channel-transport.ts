import {
  transportError,
  type GuestLink,
  type HostLink,
  type PartyTransport,
  type PeerId,
} from '../../application/party/transport'
import { listeners } from './listeners'

/** What goes over a room's channel. Every end of the room hears every frame and keeps those addressed to it. */
type Frame =
  | { kind: 'probe'; from: string }
  | { kind: 'taken'; to: string }
  | { kind: 'connect'; from: PeerId }
  | { kind: 'accept'; to: PeerId; from: string }
  | { kind: 'hostBeat'; from: string }
  | { kind: 'guestBeat'; from: PeerId }
  | { kind: 'leave'; from: PeerId }
  | { kind: 'drop'; to: PeerId }
  | { kind: 'toHost'; from: PeerId; payload: unknown }
  | { kind: 'toGuest'; to: PeerId; payload: unknown }

interface Options {
  /** Keeps separate apps (or tests) on the same origin apart. */
  namespace?: string
  /** How long, in ms, a host waits to hear the code is taken, and a guest waits for the host to answer. */
  timeout?: number
  /**
   * How often, in ms, each end tells the other it is still there. An end
   * that falls silent for 4 beats (its page closed or reloaded) is dropped,
   * as a real connection drops with its page. Off when absent.
   */
  heartbeat?: number
}

/** A room's channel, typed with its frames. */
function channelOf(name: string) {
  const channel = new BroadcastChannel(name)
  return {
    post: (frame: Frame) => channel.postMessage(frame),
    listen: (handle: (frame: Frame) => void) =>
      channel.addEventListener('message', (event) => handle((event as MessageEvent<Frame>).data)),
    close: () => channel.close(),
  }
}

/** Resolves once `answered` sees a matching frame, or with false after `timeout` ms. */
function waitFor(
  channel: ReturnType<typeof channelOf>,
  answered: (frame: Frame) => boolean,
  timeout: number,
): Promise<boolean> {
  // A promise settles once: whichever of the frame and the timeout comes second is ignored.
  return new Promise((resolve) => {
    channel.listen((frame) => {
      if (answered(frame)) resolve(true)
    })
    setTimeout(() => resolve(false), timeout)
  })
}

/** Calls `beat` every `heartbeat` ms until stopped; nothing without a heartbeat. */
function every(heartbeat: number | undefined, beat: () => void): () => void {
  if (heartbeat === undefined) return () => {}
  const timer = setInterval(beat, heartbeat)
  return () => clearInterval(timer)
}

/**
 * A party between tabs or pages of one browser profile (or one Node process),
 * over BroadcastChannel. A fake for tests and local demos: it does not cross
 * browser profiles or devices.
 */
export function createBroadcastChannelTransport({
  namespace = 'dart-counter-party',
  timeout = 200,
  heartbeat,
}: Options = {}): PartyTransport {
  const nameOf = (code: string) => `${namespace}:${code}`
  const lost = heartbeat === undefined ? Infinity : heartbeat * 4

  async function host(code: string): Promise<HostLink> {
    const channel = channelOf(nameOf(code))
    const me = crypto.randomUUID()
    channel.post({ kind: 'probe', from: me })
    if (await waitFor(channel, (frame) => frame.kind === 'taken' && frame.to === me, timeout)) {
      channel.close()
      throw transportError('roomTaken')
    }

    /** The guests, and when each was last heard from. */
    const guests = new Map<PeerId, number>()
    const connected = listeners<[PeerId]>()
    const received = listeners<[PeerId, unknown]>()
    const left = listeners<[PeerId]>()
    let open = true

    const forget = (peer: PeerId) => {
      if (guests.delete(peer)) left.emit(peer)
    }
    const drop = (peer: PeerId) => {
      if (!guests.has(peer)) return
      channel.post({ kind: 'drop', to: peer })
      forget(peer)
    }

    channel.listen((frame) => {
      if (!open) return
      switch (frame.kind) {
        case 'probe':
          channel.post({ kind: 'taken', to: frame.from })
          break
        case 'connect':
          guests.set(frame.from, Date.now())
          channel.post({ kind: 'accept', to: frame.from, from: me })
          connected.emit(frame.from)
          break
        case 'leave':
          forget(frame.from)
          break
        case 'toHost':
          if (guests.has(frame.from)) {
            guests.set(frame.from, Date.now())
            received.emit(frame.from, frame.payload)
          }
          break
        case 'guestBeat':
          if (guests.has(frame.from)) guests.set(frame.from, Date.now())
          // A guest of the host this one replaces (e.g. before a reload) learns it must join again.
          else channel.post({ kind: 'drop', to: frame.from })
          break
      }
    })
    const stopBeating = every(heartbeat, () => {
      channel.post({ kind: 'hostBeat', from: me })
      guests.forEach((last, peer) => {
        if (Date.now() - last > lost) drop(peer)
      })
    })

    return {
      code,
      send: (peer, payload) => {
        if (open && guests.has(peer)) channel.post({ kind: 'toGuest', to: peer, payload })
      },
      onConnect: connected.add,
      onMessage: received.add,
      onDisconnect: left.add,
      // A host here never loses its room: a host opened under the same code takes its guests, not its link.
      onLost: () => () => {},
      disconnect: drop,
      close: () => {
        if (!open) return
        ;[...guests.keys()].forEach(drop)
        open = false
        stopBeating()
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
    /** The host that accepted this guest, and when it was last heard from. */
    let host: string | undefined
    let lastHeard = Date.now()
    let stopBeating = () => {}
    const end = () => {
      open = false
      stopBeating()
      channel.close()
    }

    channel.listen((frame) => {
      if (!open) return
      switch (frame.kind) {
        case 'accept':
          if (frame.to !== me) break
          host = frame.from
          lastHeard = Date.now()
          break
        case 'hostBeat':
          if (frame.from === host) lastHeard = Date.now()
          break
        case 'toGuest':
          if (frame.to !== me) break
          lastHeard = Date.now()
          received.emit(frame.payload)
          break
        case 'drop':
          if (frame.to !== me) break
          end()
          dropped.emit()
          break
      }
    })
    channel.post({ kind: 'connect', from: me })
    if (!(await waitFor(channel, (frame) => frame.kind === 'accept' && frame.to === me, timeout))) {
      end()
      throw transportError('unreachable')
    }
    stopBeating = every(heartbeat, () => {
      if (Date.now() - lastHeard > lost) {
        end()
        dropped.emit()
        return
      }
      channel.post({ kind: 'guestBeat', from: me })
    })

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
