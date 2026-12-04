import { playerKey } from '../history'
import type { RemovedFrom } from './protocol'

/** Which player each guest's phone plays as: player token → player index. Tokens are kept by the host only. */
export type Bindings = Readonly<Record<string, number>>

/** The phones the admin removed from the party, by player token, and where: they stay out for the life of the party. */
export type Removed = Readonly<Record<string, RemovedFrom>>

/** The player token of the guest's phone bound to `player`; null if none. */
export const tokenOf = (bindings: Bindings, player: number): string | null =>
  Object.entries(bindings).find(([, bound]) => bound === player)?.[0] ?? null

/** Whether a guest's phone plays as `player`. */
export const isBound = (bindings: Bindings, player: number): boolean => tokenOf(bindings, player) !== null

/** Two names are the same player's in a party: whatever their case, and spaces around. */
export const sameName = (a: string, b: string) => playerKey(a) === playerKey(b)
