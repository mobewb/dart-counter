import type { GuestParty } from './guest'
import type { JoinedParty, PartyStore } from './party-store'
import type { Unsubscribe } from './transport'

/*
 * The party a guest's phone joined, over reloads: kept in the store while
 * the phone is in it, so opening its link again joins it straight away.
 */

/** The name this phone joined the party `code` under, to join it again; undefined if it is not in that party. */
export function rejoinName(store: PartyStore, code: string | null): string | undefined {
  const joined = store.joined()
  return joined && joined.code === code ? joined.name : undefined
}

/**
 * Keeps `party` in the store for `guest`, until the phone is out of it for
 * good: removed by the admin, or the party ended. Then opening the link again
 * starts from the join form.
 */
export function rememberJoinedParty(guest: GuestParty, store: PartyStore, party: JoinedParty): Unsubscribe {
  store.saveJoined(party)
  const forgetOnceOut = () => {
    const { status } = guest.getState()
    if (status === 'removed' || status === 'ended') {
      store.clearJoined()
      stop()
    }
  }
  const stop = guest.subscribe(forgetOnceOut)
  return stop
}

/** The guest leaves the party: this phone forgets it. */
export const leaveJoinedParty = (store: PartyStore) => store.clearJoined()
