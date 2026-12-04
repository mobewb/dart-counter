import { MAX_PLAYERS } from '../match-setup'
import { sameName, tokenOf, type Bindings, type Removed } from './bindings'
import type { PartyPlayer, PartySnapshot, RejectReason } from './protocol'
import { createListeners, onGuestMessages, replyOver } from './service'
import type { HostLink, PeerId, Unsubscribe } from './transport'

/** Why the admin cannot play under a name: another player has it, or the party already has the most players a match takes. */
export type AdminRefusal = 'nameTaken' | 'partyFull'

export interface HostLobbyState {
  code: string
  /** In throwing order. */
  players: PartyPlayer[]
  /** Which player each guest's phone plays as, to hand over to the match. */
  bindings: Bindings
  /** The phones the admin removed: they stay out for the life of the party. */
  removed: Removed
}

/** The admin's lobby: guests add themselves, the admin arranges the players. */
export interface PartyLobby {
  getState(): HostLobbyState
  /** Calls `listener` after every change; for React's useSyncExternalStore. */
  subscribe(listener: () => void): Unsubscribe
  /** The party's room is lost for good (see HostLink.onLost): no guest can reach the lobby any more. */
  onLost(listener: () => void): Unsubscribe
  /** Adds a player with no device; false if the name is taken. */
  addPlayer(name: string): boolean
  /** Removes a player; a guest's phone is dropped. */
  removePlayer(player: number): void
  /** Gives the guest's phone of player `guest` the player `to`, who has no device; the guest's own entry goes. */
  linkGuest(guest: number, to: number): void
  movePlayer(from: number, to: number): void
  /** "I'm playing": puts the admin in the players under `name`, or takes them out (null). Null once done, else why not. */
  setAdmin(name: string | null): AdminRefusal | null
  /**
   * Stops answering on the link and hands it over, open, to the match
   * (see hostPartyMatch), with the guests joined; closing the lobby then leaves it open.
   */
  release(): Handover
  /** Ends the party: every guest is disconnected and the room code freed. Does nothing once released. */
  close(): void
}

/** The admin's own player's name, if they play. */
export const adminOf = (players: readonly PartyPlayer[]): string | null =>
  players.find((player) => player.device === 'host')?.name ?? null

/** What a host keeps of its lobby to open it again after a reload. */
export type SavedLobby = Pick<HostLobbyState, 'players' | 'bindings' | 'removed'>

/** The lobby's seats as they were before a reload; the guests' phones join again with their tokens. */
function savedSeats({ players, bindings }: SavedLobby): Seat[] {
  return players.map(({ name, device }, player) => {
    const token = device === 'guest' ? tokenOf(bindings, player) : null
    return { name, holder: device === 'host' ? HOST : token !== null ? guestHolder(token) : null }
  })
}

/** The guests' phones joined, by connection, with the player token each joined with. */
export type JoinedPhones = ReadonlyMap<PeerId, string>

/** What the lobby hands over to the match when it starts, and the match back to the lobby after it. */
export interface Handover {
  link: HostLink
  guests: JoinedPhones
  /** The phones the admin removed so far: they stay out. */
  removed: Removed
}

/** Whose phone enters a seat's darts: the host's (the admin's), a guest's by its player token, or none (null). */
type Holder = { device: 'host' } | { device: 'guest'; token: string } | null

interface Seat {
  name: string
  holder: Holder
}

const HOST: Holder = { device: 'host' }
const guestHolder = (token: string): Holder => ({ device: 'guest', token })
/** The player token of the guest's phone holding `seat`; null for the host's or none. */
const tokenAt = ({ holder }: Seat): string | null => (holder?.device === 'guest' ? holder.token : null)
const isAdmin = ({ holder }: Seat) => holder?.device === 'host'

/** The players of a party's match, in order, with their bindings: what the lobby opens again with after a match. */
export interface Roster {
  names: readonly string[]
  /** Which player each guest's phone played as. */
  bindings: Bindings
}

interface LobbyOptions {
  /** The admin's name if they play, else null. */
  admin: string | null
  /** The players of the match just played: they are kept. */
  roster?: Roster
  /** The guests' phones still connected after the match (see PartyMatchHost.toLobby): they get the lobby straight away. */
  guests?: JoinedPhones
  /** The lobby the host had before a reload; the guests' phones join again with their tokens. */
  restore?: SavedLobby
  /** The phones the admin removed earlier in the party (see HostLobbyState.removed). */
  removed?: Removed
}

const guestOrHost = (token: string | null, admin: boolean): Holder =>
  token !== null ? guestHolder(token) : admin ? HOST : null

/** The match's players as seats: a guest's phone keeps its player, the admin theirs, the others have no device. */
function seatsOf({ names, bindings }: Roster, admin: string | null): Seat[] {
  return names.map((name, player) => ({
    name,
    holder: guestOrHost(tokenOf(bindings, player), admin !== null && sameName(name, admin)),
  }))
}

/**
 * Runs the lobby of a party over `link`: guests join by name (unique in the
 * party), and every phone gets the player list after each change. With
 * `restore`, it is the lobby the host had before a reload.
 */
export function hostLobby(
  link: HostLink,
  { admin, roster, guests, restore, removed: removedBefore = restore?.removed ?? {} }: LobbyOptions,
): PartyLobby {
  let seats: Seat[] = restore
    ? savedSeats(restore)
    : roster
      ? seatsOf(roster, admin)
      : admin === null
        ? []
        : [{ name: admin.trim(), holder: HOST }]
  /** Joined guests' phones, by the token they joined with. */
  const peers = new Map<PeerId, string>(guests)
  let removed = removedBefore
  const listeners = createListeners()
  let released = false

  const isOnline = (seat: Seat) => {
    const token = tokenAt(seat)
    return isAdmin(seat) || (token !== null && [...peers.values()].includes(token))
  }
  const bindingsOf = (): Bindings =>
    Object.fromEntries(
      seats.flatMap((seat, player) => {
        const token = tokenAt(seat)
        return token === null ? [] : [[token, player]]
      }),
    )
  const compute = (): HostLobbyState => ({
    code: link.code,
    players: seats.map((seat) => ({ name: seat.name, device: seat.holder?.device ?? null, online: isOnline(seat) })),
    bindings: bindingsOf(),
    removed,
  })
  let state = compute()

  const reply = replyOver(link)
  const snapshotFor = (token: string): PartySnapshot => {
    const you = seats.findIndex((seat) => tokenAt(seat) === token)
    return { match: null, players: state.players, you: you < 0 ? null : you }
  }

  function changed() {
    state = compute()
    peers.forEach((token, peer) => reply(peer, { type: 'snapshot', snapshot: snapshotFor(token) }))
    listeners.notify()
  }

  const taken = (name: string, except?: number) => seats.some((seat, i) => i !== except && sameName(seat.name, name))

  function join(peer: PeerId, name: string, token: string): RejectReason | undefined {
    // Removed while offline, or back after being removed: it stays out.
    const from = removed[token]
    if (from) {
      reply(peer, { type: 'removed', from })
      link.disconnect(peer)
      return undefined
    }
    // A player with no device is the admin's to link to a phone: a guest cannot take them by name.
    if (!seats.some((seat) => tokenAt(seat) === token)) {
      if (taken(name)) return 'nameTaken'
      if (seats.length >= MAX_PLAYERS) return 'partyFull'
      seats = [...seats, { name: name.trim(), holder: guestHolder(token) }]
    }
    peers.set(peer, token)
    changed()
    return undefined
  }

  const unsubscribe = [
    // Only joining makes sense before the match.
    onGuestMessages(link, (peer, message) =>
      message.type === 'join' ? join(peer, message.name, message.token) : 'notJoined',
    ),
    link.onDisconnect((peer) => {
      if (peers.delete(peer)) changed()
    }),
  ]

  // Opened again after a match: the phones still connected get the lobby straight away.
  if (peers.size > 0) changed()

  const dropPhone = (holder: string) => {
    peers.forEach((token, peer) => {
      if (token !== holder) return
      peers.delete(peer)
      reply(peer, { type: 'removed', from: 'lobby' })
      link.disconnect(peer)
    })
  }

  return {
    getState: () => state,
    onLost: link.onLost,
    subscribe: listeners.subscribe,
    addPlayer(name) {
      if (name.trim() === '' || taken(name) || seats.length >= MAX_PLAYERS) return false
      seats = [...seats, { name: name.trim(), holder: null }]
      changed()
      return true
    },
    removePlayer(player) {
      const seat = seats[player]
      if (!seat || isAdmin(seat)) return
      seats = seats.filter((_, i) => i !== player)
      const token = tokenAt(seat)
      if (token !== null) {
        removed = { ...removed, [token]: 'lobby' }
        dropPhone(token)
      }
      changed()
    },
    linkGuest(guest, to) {
      const from = seats[guest]
      const target = seats[to]
      if (!from || !target || tokenAt(from) === null || target.holder !== null) return
      seats = seats.flatMap((seat, i) => (i === guest ? [] : i === to ? [{ ...seat, holder: from.holder }] : [seat]))
      changed()
    },
    movePlayer(from, to) {
      const seat = seats[from]
      if (!seat || to < 0 || to >= seats.length || from === to) return
      const rest = seats.filter((_, i) => i !== from)
      seats = [...rest.slice(0, to), seat, ...rest.slice(to)]
      changed()
    },
    setAdmin(name) {
      const at = seats.findIndex(isAdmin)
      if (name === null) {
        if (at >= 0) {
          seats = seats.filter((_, i) => i !== at)
          changed()
        }
        return null
      }
      if (name.trim() === '' || taken(name, at)) return 'nameTaken'
      if (at < 0 && seats.length >= MAX_PLAYERS) return 'partyFull'
      seats =
        at >= 0
          ? seats.map((seat, i) => (i === at ? { ...seat, name: name.trim() } : seat))
          : [{ name: name.trim(), holder: HOST }, ...seats]
      changed()
      return null
    },
    release() {
      released = true
      unsubscribe.forEach((stop) => stop())
      return { link, guests: new Map(peers), removed }
    },
    close() {
      if (released) return
      unsubscribe.forEach((stop) => stop())
      peers.forEach((_, peer) => reply(peer, { type: 'partyEnded' }))
      link.close()
    },
  }
}
