import { useEffect, useState } from 'react'
import type { Dart } from '../../domain'
import type { CurrentMatch, MatchRepository } from '../../application/match-repository'
import {
  backToLobby,
  endHostedParty,
  hostsSavedLobby,
  startHostedMatch,
  type HostedMatch,
} from '../../application/party/hosting'
import type { PartyStore } from '../../application/party/party-store'
import type { PartyStart, Reopened } from './HostLobby'

/**
 * The party this phone hosts, through its screens: the lobby, the match, the
 * lobby again after it, until the admin ends it. What a reload needs is kept
 * in `store` (see application/party/hosting). If the party's room is lost
 * mid-match, the match goes on, on this phone alone, from its `darts`.
 */
export function useHostedParty(
  repository: MatchRepository,
  store: PartyStore,
  aloneFrom: (darts: readonly Dart[]) => void,
) {
  // Back to the lobby this phone hosted before a reload.
  const [hosting, setHosting] = useState(() => hostsSavedLobby(store))
  /** The party's match, once started. */
  const [match, setMatch] = useState<HostedMatch | null>(null)
  /** The party's lobby, back after a match. */
  const [reopened, setReopened] = useState<Reopened | null>(null)

  // The room is lost for good: no guest can reach the match any more, so it goes on as on a single device.
  useEffect(
    () =>
      match?.party.onLost(() => {
        aloneFrom(match.party.getState().match.darts)
        match.party.close()
        setMatch(null)
      }),
    [match, aloneFrom],
  )

  return {
    /** The lobby is on screen. */
    hosting,
    match,
    reopened,
    /** Opens a new party's lobby. */
    host: () => setHosting(true),
    /** The party's match, opened again after a reload (see reopenHostedMatch). */
    resume: setMatch,
    /** The admin starts the match `current`: the party sends it to the guests. */
    start({ link, guests, removed, bindings, admin }: PartyStart, current: CurrentMatch) {
      setMatch({
        party: startHostedMatch(link, store, { repository, current, bindings, guests, removed, admin }),
        admin,
      })
      setReopened(null)
      setHosting(false)
    },
    /** A rematch, or the admin ending the match: the party goes back to its lobby, where new guests can join. */
    toLobby() {
      if (!match) return
      setReopened({ lobby: backToLobby(match.party, store, match.admin), admin: match.admin })
      setHosting(true)
      setMatch(null)
    },
    /** The admin leaves the lobby: the party ends. */
    leaveLobby() {
      endHostedParty(reopened?.lobby, store)
      setReopened(null)
      setHosting(false)
    },
    /** The admin ends the party from its match. */
    end() {
      endHostedParty(match?.party, store)
      setMatch(null)
    },
  }
}
