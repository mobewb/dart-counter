import type { Dart } from '../../domain'
import { openMatch, throwDart, undoDart, type Match } from '../match'
import type { CurrentMatch, MatchRepository } from '../match-repository'
import { saveProgress } from '../match-persistence'
import { toMatchSetup } from '../modes'
import { isBound, sameName, type Bindings, type Removed } from './bindings'
import type { Handover, JoinedPhones } from './lobby'
import { mayThrow, mayUndo } from './intents'
import type { GuestMessage, PartyPlayer, PartySnapshot, PlayerDevice, RejectReason } from './protocol'
import { createListeners, onGuestMessages, replyOver } from './service'
import type { HostLink, PeerId, Unsubscribe } from './transport'

export interface PartyMatchHostState {
  match: Match
  players: PartyPlayer[]
  /** Kept so a reloaded host can give guests back their players. */
  bindings: Bindings
  /** The phones the admin removed: they stay out for the life of the party. */
  removed: Removed
}

/** The admin's device: the only source of truth of the party (host-authoritative). */
export interface PartyMatchHost {
  getState(): PartyMatchHostState
  /** Calls `listener` after every change; for React's useSyncExternalStore. */
  subscribe(listener: () => void): Unsubscribe
  /** The party's room is lost for good (see HostLink.onLost): no guest can reach the match any more. */
  onLost(listener: () => void): Unsubscribe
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
  /** The admin's own player's name, if they play: their darts are entered on the host. */
  admin?: string | null
  /** Guests' phones already connected, by the player token they joined with: the lobby's, handed over (see PartyLobby.release). */
  guests?: JoinedPhones
  /** The phones the admin removed earlier in the party (see PartyMatchHostState.removed). */
  removed?: Removed
  now?: () => number
}

/**
 * Hosts a party over `link`: owns the match, validates the guests' intents,
 * saves each change, and sends every guest a full snapshot after each one.
 */
export function hostPartyMatch(
  link: HostLink,
  {
    repository,
    current,
    bindings: bound = {},
    admin = null,
    guests = new Map(),
    removed: removedBefore = {},
    now = Date.now,
  }: Options,
): PartyMatchHost {
  let bindings = bound
  let removed = removedBefore
  let match: Match = openMatch(current.setup, current.darts)
  /** Guests that have joined, and the player each plays as (null for a spectator). */
  const joined = new Map<PeerId, number | null>([...guests].map(([peer, token]) => [peer, bindings[token] ?? null]))
  /** The player token each joined guest's phone joined with, to hand back to the lobby. */
  const tokens = new Map(guests)
  const listeners = createListeners()
  let saving = Promise.resolve()

  const deviceOf = (name: string, player: number): PlayerDevice =>
    isBound(bindings, player) ? 'guest' : admin !== null && sameName(name, admin) ? 'host' : null
  const players = (): PartyPlayer[] =>
    match.setup.names.map((name, player) => {
      const device = deviceOf(name, player)
      return {
        name,
        device,
        online: device === 'host' || (device === 'guest' && [...joined.values()].includes(player)),
      }
    })
  let state: PartyMatchHostState = { match, players: players(), bindings, removed }

  const reply = replyOver(link)
  const snapshotFor = (you: number | null): PartySnapshot => ({
    match: { id: current.id, setup: toMatchSetup(match.setup), darts: [...match.darts] },
    players: state.players,
    you,
  })

  function changed() {
    state = { match, players: players(), bindings, removed }
    joined.forEach((you, peer) => reply(peer, { type: 'snapshot', snapshot: snapshotFor(you) }))
    listeners.notify()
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
      // Removed while offline, or back after being removed: it stays out.
      const from = removed[message.token]
      if (from) {
        reply(peer, { type: 'removed', from })
        link.disconnect(peer)
        return undefined
      }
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
        play(throwDart(match, message.dart))
      } catch {
        return 'invalidDart'
      }
      return undefined
    }
    if (player === null || !mayUndo(match, player)) return 'cannotUndo'
    play(undoDart(match))
    return undefined
  }

  const unsubscribe = [
    onGuestMessages(link, intent),
    link.onDisconnect((peer) => {
      tokens.delete(peer)
      if (joined.delete(peer)) changed()
    }),
  ]

  // The guests handed over by the lobby get the match straight away.
  if (joined.size > 0) changed()

  return {
    getState: () => state,
    subscribe: listeners.subscribe,
    onLost: link.onLost,
    throwDart: (dart) => play(throwDart(match, dart)),
    undo: () => play(undoDart(match)),
    removePlayer(player) {
      // Its phone may be offline: it is told when it comes back.
      removed = {
        ...removed,
        ...Object.fromEntries(
          Object.keys(bindings)
            .filter((token) => bindings[token] === player)
            .map((token) => [token, 'match']),
        ),
      }
      bindings = Object.fromEntries(Object.entries(bindings).filter(([, bound]) => bound !== player))
      joined.forEach((you, peer) => {
        if (you !== player) return
        joined.delete(peer)
        tokens.delete(peer)
        reply(peer, { type: 'removed', from: 'match' })
        link.disconnect(peer)
      })
      changed()
    },
    toLobby() {
      unsubscribe.forEach((stop) => stop())
      return { link, guests: new Map([...tokens].filter(([peer]) => joined.has(peer))), removed }
    },
    close() {
      joined.forEach((_, peer) => reply(peer, { type: 'partyEnded' }))
      link.close()
    },
  }
}
