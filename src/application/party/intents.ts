import type { Match } from '../match'
import { sidesOf } from '../match-setup'

/** The side a player plays for. */
const sideOf = (match: Match, player: number) => sidesOf(match.setup).findIndex((members) => members.includes(player))

/** A guest bound to `player` may enter a dart on their side's turn, by any member of the side (spec story 18). */
export function mayThrow(match: Match, player: number): boolean {
  return match.state.status !== 'finished' && sideOf(match, player) === match.state.currentPlayer
}

/**
 * A guest bound to `player` may take back their side's darts of the turn in
 * progress, whichever member entered them (any member may enter them). Once a
 * turn is over, even with a single side, its darts are only the admin's to
 * undo, as are a finished match's.
 */
export function mayUndo(match: Match, player: number): boolean {
  const { status, turnDarts, currentPlayer } = match.state
  return status !== 'finished' && turnDarts.length > 0 && currentPlayer === sideOf(match, player)
}
