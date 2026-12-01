import { MAX_PLAYERS } from '../match-setup'
import type { Bindings } from './bindings'
import { PROTOCOL_VERSION, parseGuestMessage, toWire, type HostMessage, type PartyPlayer, type PartySnapshot, type RejectReason } from './protocol'
import type { HostLink, PeerId, Unsubscribe } from './transport'

/** Why the admin cannot play under a name: another player has it, or the party already has the most players a match takes. */
export type AdminRefusal = 'nameTaken' | 'partyFull'

/** A player of the lobby, as the admin sees it. */
export interface LobbyPlayer {
  name: string
  /** Whose phone enters this player's darts: the host's (the admin), a guest's, or none yet (the admin does). */
  device: 'host' | 'guest' | null
  /** The phone is connected: always for the host, never for no device. */
  online: boolean
}

export interface HostLobbyState {
  code: string
  /** In throwing order. */
  players: LobbyPlayer[]
  /** Which player each guest's phone plays as, to hand over to the match. */
  bindings: Bindings
}

/** The admin's lobby: guests add themselves, the admin arranges the players. */
export interface HostLobby {
  getState(): HostLobbyState
  /** Calls `listener` after every change; for React's useSyncExternalStore. */
  subscribe(listener: () => void): Unsubscribe
  /** Adds a player with no device; false if the name is taken. */
  addPlayer(name: string): boolean
  /** Removes a player; a guest's phone is dropped. */
  removePlayer(player: number): void
  /** Gives the guest's phone of player `guest` the player `to`, who has no device; the guest's own entry goes. */
  link(guest: number, to: number): void
  movePlayer(from: number, to: number): void
  /** "I'm playing": puts the admin in the players under `name`, or takes them out (null). Null once done, else why not. */
  setAdmin(name: string | null): AdminRefusal | null
  /**
   * Stops answering on the link and hands it over, open, to the match
   * (see hostParty), with the guests joined; closing the lobby then leaves it open.
   */
  release(): Handover
  /** Ends the party: every guest is disconnected and the room code freed. Does nothing once released. */
  close(): void
}

/** What a host keeps of its lobby to open it again after a reload. */
export type SavedLobby = Pick<HostLobbyState, 'players' | 'bindings'>

/** The lobby's seats as they were before a reload; the guests' phones join again with their tokens. */
function savedSeats({ players, bindings }: SavedLobby): Seat[] {
  const tokenOf = (player: number) => Object.entries(bindings).find(([, bound]) => bound === player)?.[0] ?? null
  return players.map(({ name, device }, player) => ({ name, holder: device === 'host' ? HOST : device === 'guest' ? tokenOf(player) : null }))
}

/** What the lobby hands over to the match when it starts. */
export interface Handover {
  link: HostLink
  /** The guests' phones joined, by connection, with the player token each joined with. */
  guests: ReadonlyMap<PeerId, string>
}

interface Seat {
  name: string
  /** The guest's player token, or 'host' for the admin, or null for no device. */
  holder: string | null
}

const HOST = 'host'

const sameName = (a: string, b: string) => a.trim().toLocaleLowerCase() === b.trim().toLocaleLowerCase()

/** The party a lobby opens again with, after a match (see HostParty.toLobby). */
export interface Roster extends Handover {
  /** The match's players, in order. */
  names: readonly string[]
  /** Which player each guest's phone played as. */
  bindings: Bindings
}

interface LobbyOptions {
  /** The admin's name if they play, else null. */
  admin: string | null
  /** The party of the match just played: its players and guests' phones are kept. */
  roster?: Omit<Roster, 'link'>
  /** The lobby the host had before a reload; the guests' phones join again with their tokens. */
  restore?: SavedLobby
}

/** The match's players as seats: a guest's phone keeps its player, the admin theirs, the others have no device. */
function seatsOf({ names, bindings }: Omit<Roster, 'link' | 'guests'>, admin: string | null): Seat[] {
  const holders = Object.entries(bindings)
  return names.map((name, player) => ({
    name,
    holder: holders.find(([, bound]) => bound === player)?.[0] ?? (admin !== null && sameName(name, admin) ? HOST : null),
  }))
}

/**
 * Runs the lobby of a party over `link`: guests join by name (unique in the
 * party), and every phone gets the player list after each change. With
 * `restore`, it is the lobby the host had before a reload.
 */
export function hostLobby(link: HostLink, { admin, roster, restore }: LobbyOptions): HostLobby {
  let seats: Seat[] = restore ? savedSeats(restore) : roster ? seatsOf(roster, admin) : admin === null ? [] : [{ name: admin.trim(), holder: HOST }]
  /** Joined guests' phones, by the token they joined with. */
  const peers = new Map<PeerId, string>(roster?.guests)
  const subscribers = new Set<() => void>()
  let released = false

  const isOnline = (holder: string | null) => holder === HOST || (holder !== null && [...peers.values()].includes(holder))
  const deviceOf = (holder: string | null) => (holder === HOST ? 'host' : holder === null ? null : 'guest')
  const bindingsOf = (): Bindings => Object.fromEntries(seats.flatMap((seat, player) => (seat.holder && seat.holder !== HOST ? [[seat.holder, player]] : [])))
  const compute = (): HostLobbyState => ({
    code: link.code,
    players: seats.map(({ name, holder }) => ({ name, device: deviceOf(holder), online: isOnline(holder) })),
    bindings: bindingsOf(),
  })
  let state = compute()

  const reply = (peer: PeerId, message: HostMessage) => link.send(peer, toWire(message))
  const snapshotFor = (token: string): PartySnapshot => {
    const you = seats.findIndex((seat) => seat.holder === token)
    const players: PartyPlayer[] = state.players.map(({ name, device, online }) => ({ name, guest: device === 'guest', online }))
    return { match: null, players, you: you < 0 ? null : you }
  }

  function changed() {
    state = compute()
    peers.forEach((token, peer) => reply(peer, { type: 'snapshot', snapshot: snapshotFor(token) }))
    subscribers.forEach((listener) => listener())
  }

  const taken = (name: string, except?: number) => seats.some((seat, i) => i !== except && sameName(seat.name, name))

  function join(peer: PeerId, name: string, token: string): RejectReason | undefined {
    // A player with no device is the admin's to link to a phone: a guest cannot take them by name.
    if (!seats.some((seat) => seat.holder === token)) {
      if (taken(name)) return 'nameTaken'
      if (seats.length >= MAX_PLAYERS) return 'partyFull'
      seats = [...seats, { name: name.trim(), holder: token }]
    }
    peers.set(peer, token)
    changed()
    return undefined
  }

  const unsubscribe = [
    link.onMessage((peer, raw) => {
      const parsed = parseGuestMessage(raw)
      if (!parsed.ok) {
        if (parsed.error === 'versionMismatch') reply(peer, { type: 'versionMismatch', version: PROTOCOL_VERSION })
        return
      }
      const { message } = parsed
      const reason = message.type === 'join' ? join(peer, message.name, message.token) : 'notJoined'
      if (reason) reply(peer, { type: 'rejected', reason })
    }),
    link.onDisconnect((peer) => {
      if (peers.delete(peer)) changed()
    }),
  ]

  // Opened again after a match: the phones still connected get the lobby straight away.
  if (peers.size > 0) changed()

  const dropHolder = (holder: string | null) => {
    peers.forEach((token, peer) => {
      if (token !== holder) return
      peers.delete(peer)
      reply(peer, { type: 'removed' })
      link.disconnect(peer)
    })
  }

  return {
    getState: () => state,
    subscribe(listener) {
      subscribers.add(listener)
      return () => void subscribers.delete(listener)
    },
    addPlayer(name) {
      if (name.trim() === '' || taken(name) || seats.length >= MAX_PLAYERS) return false
      seats = [...seats, { name: name.trim(), holder: null }]
      changed()
      return true
    },
    removePlayer(player) {
      const seat = seats[player]
      if (!seat || seat.holder === HOST) return
      seats = seats.filter((_, i) => i !== player)
      dropHolder(seat.holder)
      changed()
    },
    link(guest, to) {
      const from = seats[guest]
      const target = seats[to]
      if (!from || !target || deviceOf(from.holder) !== 'guest' || target.holder !== null) return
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
      const at = seats.findIndex((seat) => seat.holder === HOST)
      if (name === null) {
        if (at >= 0) (seats = seats.filter((_, i) => i !== at)), changed()
        return null
      }
      if (name.trim() === '' || taken(name, at)) return 'nameTaken'
      if (at < 0 && seats.length >= MAX_PLAYERS) return 'partyFull'
      seats = at >= 0 ? seats.map((seat, i) => (i === at ? { ...seat, name: name.trim() } : seat)) : [{ name: name.trim(), holder: HOST }, ...seats]
      changed()
      return null
    },
    release() {
      released = true
      unsubscribe.forEach((stop) => stop())
      return { link, guests: new Map(peers) }
    },
    close() {
      if (released) return
      unsubscribe.forEach((stop) => stop())
      peers.forEach((_, peer) => reply(peer, { type: 'partyEnded' }))
      link.close()
    },
  }
}
