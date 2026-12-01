import type { Dart } from '../../domain'
import { openMatch, throwDart as addDart, undoDart, type Match } from '../match'
import type { CurrentMatch, MatchRepository } from '../match-repository'
import { saveProgress } from '../match-persistence'
import { toMatchSetup } from '../modes'
import { bindGuest, type Bindings } from './bindings'
import { mayThrow, mayUndo } from './intents'
import { PROTOCOL_VERSION, parseGuestMessage, toWire, type GuestMessage, type HostMessage, type PartyPlayer, type PartySnapshot, type RejectReason } from './protocol'
import type { HostLink, PeerId, Unsubscribe } from './transport'

export interface HostPartyState {
  match: Match
  players: PartyPlayer[]
  /** Kept so a reloaded host can give guests back their players. */
  bindings: Bindings
}

/** The admin's device: the only source of truth of the party (host-authoritative). */
export interface HostParty {
  getState(): HostPartyState
  /** Calls `listener` after every change; for React's useSyncExternalStore. */
  subscribe(listener: () => void): Unsubscribe
  /** The admin enters a dart, for whichever side is up. */
  throwDart(dart: Dart): void
  /** The admin takes back the last dart, across turns too. */
  undo(): void
  /** Ends the party: every guest is disconnected and the room code freed. */
  close(): void
}

interface Options {
  repository: MatchRepository
  /** The match being played; saved after every change, as on a single device. */
  current: CurrentMatch
  /** Guests already bound, e.g. after the host reloaded. */
  bindings?: Bindings
  now?: () => number
}

/**
 * Hosts a party over `link`: owns the match, validates the guests' intents,
 * saves each change, and sends every guest a full snapshot after each one.
 */
export function hostParty(link: HostLink, { repository, current, bindings: bound = {}, now = Date.now }: Options): HostParty {
  let match: Match = openMatch(current.setup, current.darts)
  let bindings = bound
  /** Guests that have joined, and the player each plays as (null for a spectator). */
  const joined = new Map<PeerId, number | null>()
  const subscribers = new Set<() => void>()
  let saving = Promise.resolve()

  const players = (): PartyPlayer[] => match.setup.names.map((name, player) => ({
    name,
    guest: Object.values(bindings).includes(player),
    online: [...joined.values()].includes(player),
  }))
  let state: HostPartyState = { match, players: players(), bindings }

  const reply = (peer: PeerId, message: HostMessage) => link.send(peer, toWire(message))
  const snapshotFor = (you: number | null): PartySnapshot => ({ match: { id: current.id, setup: toMatchSetup(match.setup), darts: [...match.darts] }, players: state.players, you })

  function changed() {
    state = { match, players: players(), bindings }
    joined.forEach((you, peer) => reply(peer, { type: 'snapshot', snapshot: snapshotFor(you) }))
    subscribers.forEach((listener) => listener())
  }

  function play(next: Match) {
    if (next === match) return
    match = next
    const saved = match
    saving = saving.then(() => saveProgress(repository, current, saved, now())).catch(() => {})
    changed()
  }

  function intent(peer: PeerId, message: GuestMessage): RejectReason | undefined {
    if (message.type === 'join') {
      const result = bindGuest(bindings, match.setup.names, message.name, message.token)
      if (!result.ok) return result.reason
      bindings = result.bindings
      joined.set(peer, result.player)
      changed()
      return undefined
    }
    if (!joined.has(peer)) return 'notJoined'
    const player = joined.get(peer) ?? null
    if (message.type === 'throw') {
      if (player === null || !mayThrow(match, player)) return 'notYourTurn'
      try {
        play(addDart(match, message.dart))
      } catch {
        return 'invalidDart'
      }
      return undefined
    }
    if (player === null || !mayUndo(match, player)) return 'cannotUndo'
    play(undoDart(match))
    return undefined
  }

  link.onMessage((peer, raw) => {
    const parsed = parseGuestMessage(raw)
    if (!parsed.ok) {
      if (parsed.error === 'versionMismatch') reply(peer, { type: 'versionMismatch', version: PROTOCOL_VERSION })
      return
    }
    const reason = intent(peer, parsed.message)
    if (reason) reply(peer, { type: 'rejected', reason })
  })

  link.onDisconnect((peer) => {
    if (joined.delete(peer)) changed()
  })

  return {
    getState: () => state,
    subscribe(listener) {
      subscribers.add(listener)
      return () => void subscribers.delete(listener)
    },
    throwDart: (dart) => play(addDart(match, dart)),
    undo: () => play(undoDart(match)),
    close: () => link.close(),
  }
}
