import type { CurrentMatch, MatchRepository } from '../match-repository'
import type { Bindings, Removed } from './bindings'
import { hostPartyMatch, type PartyMatchHost, type PartyMatchHostState } from './host'
import { hostLobby, type JoinedPhones, type PartyLobby, type SavedLobby } from './lobby'
import type { HostedParty, PartyStore } from './party-store'
import { openRoom } from './room-code'
import { isTransportError, type HostLink, type PartyTransport } from './transport'

/*
 * The party a phone hosts, over reloads: its lobby or its match is kept in
 * the store after every change, and opened again under the same room code.
 */

/** The room this phone hosted before a reload, under its code; else a room under a fresh code. */
const reopenRoom = (transport: PartyTransport, saved: Pick<HostedParty, 'code'> | undefined) =>
  openRoom(transport, { reclaim: saved?.code })

/** The lobby this phone hosted before a reload, if any. */
export function savedLobby(store: PartyStore): (SavedLobby & { code: string }) | undefined {
  const hosted = store.hosted()
  return hosted?.phase === 'lobby' ? hosted : undefined
}

/** Whether this phone hosted a lobby before a reload: the app goes back to it. */
export const hostsSavedLobby = (store: PartyStore): boolean => savedLobby(store) !== undefined

/** The admin ends the party, from its lobby or its match: every guest is told, and this phone forgets it. */
export function endHostedParty(party: Pick<PartyLobby, 'close'> | undefined, store: PartyStore) {
  party?.close()
  store.clearHosted()
}

/**
 * Opens the lobby's room: the one this phone hosted before a reload, with
 * the lobby it had, or a fresh one. If another host holds that code by now,
 * the saved lobby is forgotten and a fresh room opened instead.
 */
export async function openLobbyRoom(
  transport: PartyTransport,
  store: PartyStore,
): Promise<{ link: HostLink; restore?: SavedLobby }> {
  const restore = savedLobby(store)
  try {
    return { link: await reopenRoom(transport, restore), restore }
  } catch (error) {
    if (!restore || !isTransportError(error, 'roomTaken')) throw error
    store.clearHosted()
    return { link: await reopenRoom(transport, undefined) }
  }
}

/** Once the party's room is lost for good, a reload must not try to take it back: this phone forgets the party. */
const forgetWhenLost = (link: HostLink, store: PartyStore) => link.onLost(() => store.clearHosted())

/** Runs the party's lobby over `link` (see hostLobby), and keeps it in `store` after every change. */
export function hostedLobby(link: HostLink, store: PartyStore, options: Parameters<typeof hostLobby>[1]): PartyLobby {
  const lobby = hostLobby(link, options)
  forgetWhenLost(link, store)
  const save = () => {
    const { code, players, bindings, removed } = lobby.getState()
    store.saveHosted({ code, phase: 'lobby', players, bindings, removed })
  }
  save()
  lobby.subscribe(save)
  return lobby
}

/** A rematch, or the admin ending the match: the party goes back to its lobby, with its players and guests' phones. */
export function backToLobby(party: PartyMatchHost, store: PartyStore, admin: string | null): PartyLobby {
  const { match, bindings } = party.getState()
  const { link, guests, removed } = party.toLobby()
  return hostedLobby(link, store, { admin, roster: { names: match.setup.names, bindings }, guests, removed })
}

/** A party's match on the host's phone, and the admin's own player's name, if they play. */
export interface HostedMatch {
  party: PartyMatchHost
  admin: string | null
}

interface MatchOptions {
  repository: MatchRepository
  current: CurrentMatch
  bindings: Bindings
  guests?: JoinedPhones
  removed?: Removed
  admin: string | null
}

/**
 * Hosts the party's match over `link` (see hostPartyMatch), and keeps what a
 * reload needs to open it again in `store`.
 */
export function startHostedMatch(
  link: HostLink,
  store: PartyStore,
  { repository, current, bindings, guests, removed, admin }: MatchOptions,
): PartyMatchHost {
  const party = hostPartyMatch(link, { repository, current, bindings, admin, guests, removed })
  forgetWhenLost(link, store)
  const save = ({ bindings, removed }: Pick<PartyMatchHostState, 'bindings' | 'removed'>) =>
    store.saveHosted({ code: link.code, phase: 'match', matchId: current.id, bindings, removed, admin })
  // Kept up to date whenever they change, e.g. a phone removed: a reload must not let it back in.
  let saved = party.getState()
  save(saved)
  party.subscribe(() => {
    const now = party.getState()
    if (now.bindings !== saved.bindings || now.removed !== saved.removed) save((saved = now))
  })
  return party
}

/**
 * After a reload, opens the party of the saved match `current` again, under
 * the same room code, so its links keep working. Null if this phone hosted
 * no party for that match; null too if the room is lost, and the match goes
 * on, on this phone alone.
 */
export async function reopenHostedMatch(
  transport: PartyTransport,
  store: PartyStore,
  { repository, current }: Pick<MatchOptions, 'repository' | 'current'>,
): Promise<HostedMatch | null> {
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
  return {
    party: startHostedMatch(link, store, {
      repository,
      current,
      bindings: hosted.bindings,
      removed: hosted.removed,
      admin: hosted.admin,
    }),
    admin: hosted.admin,
  }
}
