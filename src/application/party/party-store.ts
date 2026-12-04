import type { Bindings, Removed } from './bindings'
import type { SavedLobby } from './lobby'

/**
 * What the host's phone keeps of the party it runs, to open it again after a
 * reload under the same room code: the lobby, or the bindings of the match
 * being played and the admin's own player, if they play (the match itself
 * is the saved current match); in both, the phones the admin removed.
 */
export type HostedParty = { code: string } & (
  | ({ phase: 'lobby' } & SavedLobby)
  | { phase: 'match'; matchId: string; bindings: Bindings; removed: Removed; admin: string | null }
)

/** The party this phone joined as a guest, and under which name: opening it again joins it straight away. */
export interface JoinedParty {
  code: string
  name: string
}

/**
 * PORT: what a phone keeps of parties, over reloads. Best effort: a phone
 * whose storage is blocked still plays, it just forgets.
 */
export interface PartyStore {
  /** This device's player token in parties: joining again with it gives back the same player. Made on first use. */
  token(): string
  /** The names this device joined or hosted parties under, the latest first. */
  names(): string[]
  rememberName(name: string): void
  /** Whether the caller and buzzes are on, on this phone as a guest; off unless turned on here. */
  sound(): boolean
  saveSound(on: boolean): void
  /** The party this phone hosts; undefined if none, or unreadable. */
  hosted(): HostedParty | undefined
  saveHosted(party: HostedParty): void
  /** Forgets the hosted party, with its room secret. */
  clearHosted(): void
  /**
   * The secret the relay gave this phone for the room `code` it hosts: after
   * a reload, it takes the room back under the same code with it. Kept with
   * the hosted party; one room at a time.
   */
  roomSecret(code: string): string | undefined
  saveRoomSecret(code: string, secret: string): void
  joined(): JoinedParty | undefined
  saveJoined(party: JoinedParty): void
  clearJoined(): void
}
