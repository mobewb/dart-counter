import type { Dart } from '../../domain'
import { openMatch, type Match } from '../match'
import { parseHostMessage, toWire, type GuestMessage, type PartyPlayer, type PartySnapshot, type RejectReason } from './protocol'
import type { GuestLink, Unsubscribe } from './transport'

/**
 * - joining: connected, waiting for the host to take the guest in;
 * - joined: following the party;
 * - outdated: the host runs another protocol version; the app must reload;
 * - removed: the admin removed this phone from the party;
 * - ended: the admin ended the party;
 * - disconnected: the host dropped the guest, or is unreachable.
 */
export type GuestStatus = 'joining' | 'joined' | 'outdated' | 'removed' | 'ended' | 'disconnected'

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
export function guestParty(link: GuestLink, { name, token }: Options): GuestParty {
  let state = initial
  const subscribers = new Set<() => void>()
  const update = (patch: Partial<GuestPartyState>) => {
    state = { ...state, ...patch }
    subscribers.forEach((listener) => listener())
  }
  const send = (message: GuestMessage) => link.send(toWire(message))

  link.onMessage((raw) => {
    const parsed = parseHostMessage(raw)
    if (!parsed.ok) {
      if (parsed.error === 'versionMismatch') update({ status: 'outdated' })
      return
    }
    const { message } = parsed
    if (message.type === 'versionMismatch') update({ status: 'outdated' })
    else if (message.type === 'removed') update({ status: 'removed' })
    else if (message.type === 'partyEnded') update({ status: 'ended' })
    else if (message.type === 'rejected') update({ rejection: message.reason })
    else if (message.snapshot.match === null && message.snapshot.you === null && state.match !== null) {
      // Back in the lobby for a rematch, from watching: the spectator asks to play this time.
      update({ status: 'joining', matchId: null, match: null, rejection: null })
      join(joinedAs)
    } else {
      const replayed = replay(message.snapshot)
      if (replayed) update({ ...replayed, status: 'joined', players: message.snapshot.players, you: message.snapshot.you, rejection: null })
    }
  })
  // Once removed or ended, the drop that follows is no news.
  link.onDisconnect(() => state.status !== 'removed' && state.status !== 'ended' && update({ status: 'disconnected' }))

  /** The name this phone last asked to join as. */
  let joinedAs = name
  const join = (as: string) => {
    joinedAs = as
    send({ type: 'join', name: as, token })
  }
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
    close: () => link.close(),
  }
}
