import { describe, expect, it } from 'vitest'
import type { Dart } from '../../domain'
import { openMatch } from '../match'
import { startMatch } from '../match-setup'
import { mayThrow, mayUndo } from './intents'

const miss: Dart = { segment: 0, multiplier: 1 }
const misses = (n: number) => Array.from({ length: n }, () => miss)
const solo = startMatch({ mode: 'clock', names: ['Ann', 'Bob'], options: {} })
// Ann & Cid (players 0, 2) against Bob (player 1).
const teams = startMatch({ mode: 'clock', names: ['Ann', 'Bob', 'Cid'], options: {}, teams: [1, 2, 1] })

describe('who may throw', () => {
  it('lets the player whose side is up throw, and no one else', () => {
    expect(mayThrow(openMatch(solo), 0)).toBe(true)
    expect(mayThrow(openMatch(solo), 1)).toBe(false)
    expect(mayThrow(openMatch(solo, misses(3)), 1)).toBe(true)
    expect(mayThrow(openMatch(solo, misses(3)), 0)).toBe(false)
  })

  it('lets any member of the side throw on its turn', () => {
    expect(mayThrow(openMatch(teams), 0)).toBe(true)
    expect(mayThrow(openMatch(teams), 2)).toBe(true)
    expect(mayThrow(openMatch(teams), 1)).toBe(false)
  })

  it('lets no one throw or undo once the match is over', () => {
    const won = openMatch(
      startMatch({
        mode: 'x01',
        names: ['Ann'],
        options: { startScore: 301, doubleIn: false, doubleOut: false, legsToWinSet: 1, setsToWinMatch: 1 },
      }),
      [...Array.from({ length: 5 }, () => ({ segment: 20, multiplier: 3 }) as Dart), { segment: 1, multiplier: 1 }],
    )
    expect(won.state.status).toBe('finished')
    expect(mayThrow(won, 0)).toBe(false)
    expect(mayUndo(won, 0)).toBe(false)
  })
})

describe('who may undo', () => {
  it('lets a player take back their own darts in the current turn', () => {
    expect(mayUndo(openMatch(solo, misses(1)), 0)).toBe(true)
    expect(mayUndo(openMatch(solo, misses(2)), 0)).toBe(true)
  })

  it('never lets a player undo a dart of a turn that is over, even their own last one', () => {
    expect(mayUndo(openMatch(solo, misses(3)), 0)).toBe(false)
    expect(mayUndo(openMatch(solo, misses(3)), 1)).toBe(false)
  })

  it("never lets a player undo across turns, or the other side's darts", () => {
    expect(mayUndo(openMatch(solo), 0)).toBe(false)
    expect(mayUndo(openMatch(solo, misses(1)), 1)).toBe(false)
    expect(mayUndo(openMatch(solo, misses(4)), 1)).toBe(true)
    expect(mayUndo(openMatch(solo, misses(4)), 0)).toBe(false)
    expect(mayUndo(openMatch(solo, misses(6)), 0)).toBe(false)
  })

  it('never lets a player alone undo across turns either: each turn of theirs starts afresh', () => {
    const alone = startMatch({ mode: 'clock', names: ['Ann'], options: {} })
    expect(mayUndo(openMatch(alone, misses(2)), 0)).toBe(true)
    expect(mayUndo(openMatch(alone, misses(3)), 0)).toBe(false)
    expect(mayUndo(openMatch(alone, misses(4)), 0)).toBe(true)
  })

  it("lets a team member undo their side's darts of the current turn, whoever entered them", () => {
    expect(mayUndo(openMatch(teams, misses(1)), 0)).toBe(true)
    expect(mayUndo(openMatch(teams, misses(1)), 2)).toBe(true)
    expect(mayUndo(openMatch(teams, misses(1)), 1)).toBe(false)
    expect(mayUndo(openMatch(teams, misses(3)), 2)).toBe(false)
  })
})
