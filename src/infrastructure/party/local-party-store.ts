import type { PartyStore } from '../../application/party/party-store'
import {
  clearHostedParty,
  clearJoinedParty,
  defaultStore,
  loadHostedParty,
  loadJoinedParty,
  loadPartyNames,
  loadPartySound,
  loadRoomSecret,
  partyToken,
  rememberPartyName,
  saveHostedParty,
  saveJoinedParty,
  savePartySound,
  saveRoomSecret,
  type KeyValueStore,
} from '../preferences'

/** ADAPTER: the phone's parties kept in localStorage, next to the other preferences. */
export function createLocalPartyStore(store: KeyValueStore | undefined = defaultStore()): PartyStore {
  return {
    token: () => partyToken(store),
    names: () => loadPartyNames(store),
    rememberName: (name) => rememberPartyName(name, store),
    sound: () => loadPartySound(store),
    saveSound: (on) => savePartySound(on, store),
    hosted: () => loadHostedParty(store),
    saveHosted: (party) => saveHostedParty(party, store),
    clearHosted: () => clearHostedParty(store),
    roomSecret: (code) => loadRoomSecret(code, store),
    saveRoomSecret: (code, secret) => saveRoomSecret(code, secret, store),
    joined: () => loadJoinedParty(store),
    saveJoined: (party) => saveJoinedParty(party, store),
    clearJoined: () => clearJoinedParty(store),
  }
}
