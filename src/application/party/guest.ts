import type { Dart } from '../../domain'
import { openMatch, type Match } from '../match'
import type { MatchRepository } from '../match-repository'
import { toMatchSetup } from '../modes'
import {
  parseHostMessage,
  toWire,
  type GuestMessage,
  type PartyPlayer,
  type PartySnapshot,
  type RejectReason,
  type RemovedFrom,
} from './protocol'
import { createListeners } from './service'
import type { GuestLink, Unsubscribe } from './transport'

/**
 * - joining: connected, waiting for the host to take the guest in;
 * - joined: following the party;
 * - outdated: the host runs another protocol version; the app must reload;
 * - waitingForHost: the host went away (a reload, a dropped connection); the guest keeps trying to get back;
 * - removed: the admin removed this phone from the party;
 * - ended: the admin ended the party;
 * - disconnected: the host dropped the guest, or is unreachable.
 */
export type GuestStatus = 'joining' | 'joined' | 'waitingForHost' | 'outdated' | 'removed' | 'ended' | 'disconnected'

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
  /** Once removed: whether from the lobby (off the players) or the match (still in it); else null. */
  removedFrom: RemovedFrom | null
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
  /** This phone's history: a player's phone keeps the finished match, as the host does; a spectator's keeps nothing. */
  repository?: MatchRepository
  now?: () => number
  /**
   * Connects to the host again. With it, a guest whose host goes away waits
   * for it and joins again on its own once it is back; without it, the guest
   * is disconnected.
   */
  reconnect?: () => Promise<GuestLink>
  /** How long, in ms, a waiting guest waits between two tries. */
  retryEvery?: number
}

const initial: GuestPartyState = {
  status: 'joining',
  matchId: null,
  match: null,
  players: [],
  you: null,
  rejection: null,
  removedFrom: null,
}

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
export function guestParty(
  first: GuestLink,
  { name, token, repository, now = Date.now, reconnect, retryEvery = 2_000 }: Options,
): GuestParty {
  let state = initial
  let link = first
  let closed = false
  let retry: ReturnType<typeof setTimeout> | undefined
  /** The match last put in this phone's history, by id and log length: a repeated final snapshot changes nothing. */
  let saved: { id: string; darts: number } | null = null
  // Saved under the host's match id, so the history keeps one entry per match.
  const keepInHistory = () => {
    const { matchId: id, match, you } = state
    if (!repository || !id || !match || you === null) return
    const { winner } = match.state
    if (winner === null) {
      if (saved?.id === id) repository.removeFinished(id).catch(() => {})
      saved = null
    } else if (saved?.id !== id || saved.darts !== match.darts.length) {
      saved = { id, darts: match.darts.length }
      const at = now()
      repository
        .saveFinished({
          id,
          setup: toMatchSetup(match.setup),
          darts: [...match.darts],
          startedAt: at,
          updatedAt: at,
          finishedAt: at,
          winner,
          results: match.results,
          players: match.players,
        })
        .catch(() => {})
    }
  }
  const listeners = createListeners()
  const update = (patch: Partial<GuestPartyState>) => {
    state = { ...state, ...patch }
    listeners.notify()
  }
  const send = (message: GuestMessage) => link.send(toWire(message))

  /** The name this phone last asked to join as. */
  let joinedAs = name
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
      else if (message.type === 'removed') update({ status: 'removed', removedFrom: message.from })
      else if (message.type === 'partyEnded') update({ status: 'ended' })
      else if (message.type === 'rejected') update({ rejection: message.reason })
      else if (message.snapshot.match === null && message.snapshot.you === null && state.match !== null) {
        // Back in the lobby for a rematch, from watching: the spectator asks to play this time.
        update({ status: 'joining', matchId: null, match: null, rejection: null })
        join(joinedAs)
      } else {
        const replayed = replay(message.snapshot)
        if (!replayed) return
        update({
          ...replayed,
          status: 'joined',
          players: message.snapshot.players,
          you: message.snapshot.you,
          rejection: null,
        })
        keepInHistory()
      }
    })
    next.onDisconnect(() => {
      // Once removed or ended, the drop that follows is no news.
      if (closed || next !== link || state.status === 'removed' || state.status === 'ended') return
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
    subscribe: listeners.subscribe,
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
