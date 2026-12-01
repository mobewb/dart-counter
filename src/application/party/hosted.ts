import type { Bindings } from './bindings'
import type { SavedLobby } from './lobby'

/**
 * What the host's phone keeps of the party it runs, to open it again after a
 * reload under the same room code: the lobby, or the bindings of the match
 * being played and the admin's own player, if they play (the match itself
 * is the saved current match).
 */
export type HostedParty = { code: string } & ({ phase: 'lobby' } & SavedLobby | { phase: 'match'; matchId: string; bindings: Bindings; admin: string | null })
