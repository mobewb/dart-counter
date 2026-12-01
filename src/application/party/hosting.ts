import type { CurrentMatch, MatchRepository } from '../match-repository'
import type { Bindings } from './bindings'
import { hostParty, type HostParty } from './host'
import { hostLobby, type PartyLobby, type SavedLobby } from './lobby'
import type { HostedParty, PartyStore } from './party-store'
import { openRoom } from './room-code'
import type { HostLink, PartyTransport, PeerId } from './transport'

/*
 * The party a phone hosts, over reloads: its lobby or its match is kept in
 * the store after every change, and opened again under the same room code.
 */

/** The room this phone hosted before a reload, under its code; else a room under a fresh code. */
const reopenRoom = (transport: PartyTransport, saved: Pick<HostedParty, 'code'> | undefined) => openRoom(transport, { reclaim: saved?.code })

/** The lobby this phone hosted before a reload, if any. */
export function savedLobby(store: PartyStore): (SavedLobby & { code: string }) | undefined {
  const hosted = store.hosted()
  return hosted?.phase === 'lobby' ? hosted : undefined
}

/** Opens the lobby's room: the one this phone hosted before a reload, with the lobby it had, or a fresh one. */
export async function openLobbyRoom(transport: PartyTransport, store: PartyStore): Promise<{ link: HostLink; restore?: SavedLobby }> {
  const restore = savedLobby(store)
  return { link: await reopenRoom(transport, restore), restore }
}

/** Runs the party's lobby over `link` (see hostLobby), and keeps it in `store` after every change. */
export function hostedLobby(link: HostLink, store: PartyStore, options: Parameters<typeof hostLobby>[1]): PartyLobby {
  const lobby = hostLobby(link, options)
  const save = () => {
    const { code, players, bindings } = lobby.getState()
    store.saveHosted({ code, phase: 'lobby', players, bindings })
  }
  save()
  lobby.subscribe(save)
  return lobby
}

/** A rematch, or the admin ending the match: the party goes back to its lobby, with its players and guests' phones. */
export function backToLobby(party: HostParty, store: PartyStore, admin: string | null): PartyLobby {
  const { match, bindings } = party.getState()
  const { link, guests } = party.toLobby()
  return hostedLobby(link, store, { admin, roster: { names: match.setup.names, bindings, guests } })
}

/** A party's match on the host's phone, and the admin's own player's name, if they play. */
export interface HostedMatch {
  party: HostParty
  admin: string | null
}

interface MatchOptions {
  repository: MatchRepository
  current: CurrentMatch
  bindings: Bindings
  guests?: ReadonlyMap<PeerId, string>
  admin: string | null
}

/**
 * Hosts the party's match over `link` (see hostParty), and keeps what a
 * reload needs to open it again in `store`.
 */
export function hostMatch(link: HostLink, store: PartyStore, { repository, current, bindings, guests, admin }: MatchOptions): HostParty {
  const party = hostParty(link, { repository, current, bindings, guests })
  const save = (bound: Bindings) => store.saveHosted({ code: link.code, phase: 'match', matchId: current.id, bindings: bound, admin })
  save(bindings)
  // Kept up to date whenever they change, e.g. a phone removed: a reload must not give it its player back.
  let saved = party.getState().bindings
  party.subscribe(() => {
    const { bindings: now } = party.getState()
    if (now !== saved) save((saved = now))
  })
  return party
}

/**
 * After a reload, opens the party of the saved match `current` again, under
 * the same room code, so its links keep working. Null if this phone hosted
 * no party for that match; null too if the room is lost, and the match goes
 * on, on this phone alone.
 */
export async function reopenHostedMatch(transport: PartyTransport, store: PartyStore, { repository, current }: Pick<MatchOptions, 'repository' | 'current'>): Promise<HostedMatch | null> {
  const hosted = store.hosted()
  if (hosted?.phase !== 'match' || hosted.matchId !== current.id) return null
  let link: HostLink
  try {
    link = await reopenRoom(transport, hosted)
  } catch (error) {
    console.warn('Could not reopen the party', error)
    store.clearHosted()
    return null
  }
  return { party: hostMatch(link, store, { repository, current, bindings: hosted.bindings, admin: hosted.admin }), admin: hosted.admin }
}
