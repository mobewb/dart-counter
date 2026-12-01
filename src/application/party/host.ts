import type { Dart } from '../../domain'
import { openMatch, throwDart as addDart, undoDart, type Match } from '../match'
import type { CurrentMatch, MatchRepository } from '../match-repository'
import { saveProgress } from '../match-persistence'
import { toMatchSetup } from '../modes'
import type { Bindings } from './bindings'
import type { Handover } from './lobby'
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
  /**
   * The admin removes a player's phone: the player stays in the match (the
   * sides are locked), their phone is told and dropped, and the admin enters
   * their darts from then on.
   */
  removePlayer(player: number): void
  /**
   * Ends the match for the party to go back to the lobby (a rematch, or the
   * admin ending the match): stops answering on the link and hands it over,
   * open, with the guests' phones joined, spectators among them.
   */
  toLobby(): Handover
  /** Ends the party: every guest is disconnected and the room code freed. */
  close(): void
}

interface Options {
  repository: MatchRepository
  /** The match being played; saved after every change, as on a single device. */
  current: CurrentMatch
  /** Which player each guest's phone plays as: the lobby's, or the bindings kept over a host reload. */
  bindings?: Bindings
  /** Guests' phones already connected, by the player token they joined with: the lobby's, handed over (see HostLobby.release). */
  guests?: ReadonlyMap<PeerId, string>
  now?: () => number
}

/**
 * Hosts a party over `link`: owns the match, validates the guests' intents,
 * saves each change, and sends every guest a full snapshot after each one.
 */
export function hostParty(link: HostLink, { repository, current, bindings: bound = {}, guests = new Map(), now = Date.now }: Options): HostParty {
  let bindings = bound
  let match: Match = openMatch(current.setup, current.darts)
  /** Guests that have joined, and the player each plays as (null for a spectator). */
  const joined = new Map<PeerId, number | null>([...guests].map(([peer, token]) => [peer, bindings[token] ?? null]))
  /** The player token each joined guest's phone joined with, to hand back to the lobby. */
  const tokens = new Map(guests)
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
      // The players are locked once the match starts: a phone the lobby did not bind watches.
      joined.set(peer, bindings[message.token] ?? null)
      tokens.set(peer, message.token)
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

  const unsubscribe = [link.onMessage((peer, raw) => {
    const parsed = parseGuestMessage(raw)
    if (!parsed.ok) {
      if (parsed.error === 'versionMismatch') reply(peer, { type: 'versionMismatch', version: PROTOCOL_VERSION })
      return
    }
    const reason = intent(peer, parsed.message)
    if (reason) reply(peer, { type: 'rejected', reason })
  }), link.onDisconnect((peer) => {
    tokens.delete(peer)
    if (joined.delete(peer)) changed()
  })]

  // The guests handed over by the lobby get the match straight away.
  if (joined.size > 0) changed()

  return {
    getState: () => state,
    subscribe(listener) {
      subscribers.add(listener)
      return () => void subscribers.delete(listener)
    },
    throwDart: (dart) => play(addDart(match, dart)),
    undo: () => play(undoDart(match)),
    removePlayer(player) {
      bindings = Object.fromEntries(Object.entries(bindings).filter(([, bound]) => bound !== player))
      joined.forEach((you, peer) => {
        if (you !== player) return
        joined.delete(peer)
        tokens.delete(peer)
        reply(peer, { type: 'removed' })
        link.disconnect(peer)
      })
      changed()
    },
    toLobby() {
      unsubscribe.forEach((stop) => stop())
      return { link, guests: new Map([...tokens].filter(([peer]) => joined.has(peer))) }
    },
    close() {
      joined.forEach((_, peer) => reply(peer, { type: 'partyEnded' }))
      link.close()
    },
  }
}
