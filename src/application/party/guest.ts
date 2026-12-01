import type { Dart } from '../../domain'
import { openMatch, type Match } from '../match'
import { parseHostMessage, toWire, type GuestMessage, type PartyPlayer, type PartySnapshot, type RejectReason } from './protocol'
import type { GuestLink, Unsubscribe } from './transport'

/**
 * - joining: connected, waiting for the host to take the guest in;
 * - joined: following the party;
 * - outdated: the host runs another protocol version; the app must reload;
 * - waitingForHost: the host went away (a reload, a dropped connection); the guest keeps trying to get back;
 * - disconnected: the host ended the party, dropped the guest, or is unreachable.
 */
export type GuestStatus = 'joining' | 'joined' | 'waitingForHost' | 'outdated' | 'disconnected'

export interface GuestPartyState {
  status: GuestStatus
  /** The id the host saves the match under; null in the lobby. */
  matchId: string | null
  /** The host's match, rebuilt by replaying its dart log; null in the lobby. */
  match: Match | null
  players: PartyPlayer[]
  /** The player this guest plays as; null for a spectator. */
  you: number | null
  /** Why the host turned down this guest's last intent; cleared by the next snapshot. */
  rejection: RejectReason | null
}

/** A guest's phone in a party. It sends intents, never state. */
export interface GuestParty {
  getState(): GuestPartyState
  /** Calls `listener` after every change; for React's useSyncExternalStore. */
  subscribe(listener: () => void): Unsubscribe
  /** Asks to join (again) as `name`, e.g. after the name was taken. */
  join(name: string): void
  throwDart(dart: Dart): void
  undo(): void
  close(): void
}

interface Options {
  name: string
  /** This device's player token: joining again with it gives back the same player. */
  token: string
  /**
   * Connects to the host again. With it, a guest whose host goes away waits
   * for it and joins again on its own once it is back; without it, the guest
   * is disconnected.
   */
  reconnect?: () => Promise<GuestLink>
  /** How long, in ms, a waiting guest waits between two tries. */
  retryEvery?: number
}

const initial: GuestPartyState = { status: 'joining', matchId: null, match: null, players: [], you: null, rejection: null }

/** Replays a snapshot's dart log through the mode modules; undefined if it cannot be replayed. */
function replay(snapshot: PartySnapshot): Pick<GuestPartyState, 'matchId' | 'match'> | undefined {
  if (!snapshot.match) return { matchId: null, match: null }
  try {
    return { matchId: snapshot.match.id, match: openMatch(snapshot.match.setup, snapshot.match.darts) }
  } catch {
    return undefined
  }
}

/** Joins the party on the other end of `link` as `name`, and follows the host's snapshots. */
export function guestParty(first: GuestLink, { name, token, reconnect, retryEvery = 2_000 }: Options): GuestParty {
  let state = initial
  let link = first
  let closed = false
  let retry: ReturnType<typeof setTimeout> | undefined
  let joinedAs = name
  const subscribers = new Set<() => void>()
  const update = (patch: Partial<GuestPartyState>) => {
    state = { ...state, ...patch }
    subscribers.forEach((listener) => listener())
  }
  const send = (message: GuestMessage) => link.send(toWire(message))
  const join = (as: string) => {
    joinedAs = as
    send({ type: 'join', name: as, token })
  }

  function follow(next: GuestLink) {
    link = next
    next.onMessage((raw) => {
      const parsed = parseHostMessage(raw)
      if (!parsed.ok) {
        if (parsed.error === 'versionMismatch') update({ status: 'outdated' })
        return
      }
      const { message } = parsed
      if (message.type === 'versionMismatch') update({ status: 'outdated' })
      else if (message.type === 'rejected') update({ rejection: message.reason })
      else {
        const replayed = replay(message.snapshot)
        if (replayed) update({ ...replayed, status: 'joined', players: message.snapshot.players, you: message.snapshot.you, rejection: null })
      }
    })
    next.onDisconnect(() => {
      if (closed || next !== link) return
      const away = state.status === 'joined' || state.status === 'joining' || state.status === 'waitingForHost'
      if (!reconnect || !away) return update({ status: 'disconnected' })
      update({ status: 'waitingForHost' })
      tryAgain(reconnect)
    })
  }

  // The token gives the guest back their player, whatever the name.
  function tryAgain(connect: () => Promise<GuestLink>) {
    retry = setTimeout(() => {
      connect().then(
        (next) => {
          if (closed) return next.close()
          follow(next)
          join(joinedAs)
        },
        () => !closed && tryAgain(connect),
      )
    }, retryEvery)
  }

  follow(first)
  join(name)

  return {
    getState: () => state,
    subscribe(listener) {
      subscribers.add(listener)
      return () => void subscribers.delete(listener)
    },
    join,
    throwDart: (dart) => send({ type: 'throw', dart }),
    undo: () => send({ type: 'undo' }),
    close: () => {
      closed = true
      clearTimeout(retry)
      link.close()
    },
  }
}
