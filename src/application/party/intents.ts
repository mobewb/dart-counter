import type { Match } from '../match'
import { sidesOf } from '../match-setup'
import type { PartyPlayer } from './protocol'

/** The side a player plays for. */
const sideOf = (match: Match, player: number) => sidesOf(match.setup).findIndex((members) => members.includes(player))

/** A guest bound to `player` may enter a dart on their side's turn, by any member of the side (spec story 18). */
export function mayThrow(match: Match, player: number): boolean {
  return match.state.status !== 'finished' && sideOf(match, player) === match.state.currentPlayer
}

/**
 * A guest bound to `player` may take back the last dart while it is their
 * side's: through their current turn, and its last dart until the next side
 * throws. Earlier turns, and a finished match, are only the admin's to undo.
 */
export function mayUndo(match: Match, player: number): boolean {
  const last = match.steps.at(-1)
  return match.state.status !== 'finished' && last !== undefined && last.side === sideOf(match, player)
}

/**
 * The players whose darts the admin enters on the host's phone: the admin's
 * own and those with no guest's phone. Every other player enters their own.
 */
export function hostPlayers(players: readonly PartyPlayer[]): number[] {
  return players.flatMap((player, index) => (player.guest ? [] : [index]))
}
