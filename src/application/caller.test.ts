import { describe, expect, it } from 'vitest'
import type { Dart } from '../domain'
import { mood } from './caller'
import { openMatch } from './match'
import { startMatch } from './match-setup'
import type { MatchSetup } from './modes'

const s = (n: number): Dart => ({ segment: n, multiplier: 1 })
const d = (n: number): Dart => ({ segment: n, multiplier: 2 })
const t = (n: number): Dart => ({ segment: n, multiplier: 3 })
const miss: Dart = { segment: 0, multiplier: 1 }
const repeat = (dart: Dart, n: number) => Array.from({ length: n }, () => dart)

const rules = { startScore: 501, doubleIn: false, doubleOut: true, legsToWinSet: 1, setsToWinMatch: 1 }
/** What the caller announces after the last dart of the log. */
const calls = (setup: MatchSetup, darts: Dart[]) => openMatch(setup, darts).calls

const x01 = (over: Partial<typeof rules> = {}) =>
  startMatch({ mode: 'x01', names: ['Ann', 'Bob'], options: { ...rules, ...over } })

describe('caller', () => {
  it('says nothing before a visit is over', () => {
    expect(calls(x01(), [])).toEqual([])
    expect(calls(x01(), [t(20), t(20)])).toEqual([])
  })

  it('calls the visit score', () => {
    expect(calls(x01(), repeat(t(20), 3))).toEqual([
      { type: 'visit', score: 180 },
      { type: 'next', player: 'Bob' },
    ])
    expect(calls(x01(), [t(20), s(5), s(1)])).toEqual([
      { type: 'visit', score: 66 },
      { type: 'next', player: 'Bob' },
    ])
  })

  it('calls no score for a visit of misses', () => {
    expect(calls(x01(), repeat(miss, 3))).toEqual([{ type: 'noScore' }, { type: 'next', player: 'Bob' }])
  })

  it('calls a bust', () => {
    expect(calls(x01({ startScore: 40 }), [s(20), t(20)])[0]).toEqual({ type: 'bust' })
  })

  it('tells the next thrower what they require when they are on a finish', () => {
    // Ann scores 100; Bob, next, is on 501: no finish, so he is only told it is his turn.
    expect(calls(x01(), [t(20), s(20), s(20)])).toEqual([
      { type: 'visit', score: 100 },
      { type: 'next', player: 'Bob' },
    ])
    // Ann scores 180, 180, 60 (81 left) while Bob misses; after Bob's last visit, Ann requires 81.
    const log = [
      ...repeat(t(20), 3),
      ...repeat(miss, 3),
      ...repeat(t(20), 3),
      ...repeat(miss, 3),
      ...repeat(s(20), 3),
      ...repeat(miss, 3),
    ]
    expect(calls(x01(), log)).toEqual([{ type: 'noScore' }, { type: 'require', player: 'Ann', remaining: 81 }])
  })

  it('calls game shot for a leg, and the match on the last one', () => {
    expect(calls(x01({ startScore: 40, legsToWinSet: 2 }), [d(20)])[0]).toEqual({ type: 'gameShot' })
    expect(calls(x01({ startScore: 40 }), [d(20)])).toEqual([{ type: 'matchShot', winner: 'Ann' }])
  })

  it('names the team member who is next', () => {
    const teams = startMatch({
      mode: 'x01',
      names: ['Ann', 'Bob', 'Cid', 'Dee'],
      teams: [0, 1, 0, 1],
      options: { ...rules, startScore: 100 },
    })
    // Ann leaves 40; Bob misses; Cid is next on 40.
    expect(calls(teams, [s(20), s(20), s(20), ...repeat(miss, 3)])).toEqual([
      { type: 'noScore' },
      { type: 'require', player: 'Cid', remaining: 40 },
    ])
  })

  it('only announces the winner in other game modes', () => {
    const cricket = startMatch({ mode: 'cricket', options: {}, names: ['Ann'] })
    expect(calls(cricket, repeat(t(20), 3))).toEqual([])
    expect(calls(cricket, [t(20), t(19), t(18), t(17), t(16), t(15), d(25), s(25)])).toEqual([
      { type: 'winner', winner: 'Ann' },
    ])
  })

  it('calls each Killer draw, arming and knockout as it happens', () => {
    const killer = startMatch({ mode: 'killer', names: ['Ann', 'Bob'], options: { lives: 1 } })
    expect(calls(killer, [miss])).toEqual([])
    expect(calls(killer, [s(20)])).toEqual([
      { type: 'drawn', player: 'Ann', number: 20 },
      { type: 'next', player: 'Bob' },
    ])
    expect(calls(killer, [s(20), s(19), d(20)])).toEqual([{ type: 'killer', player: 'Ann' }])
    expect(calls(killer, [s(20), s(19), d(20), d(19)])).toEqual([
      { type: 'out', player: 'Bob' },
      { type: 'winner', winner: 'Ann' },
    ])
  })

  it('calls the round limit leader, the winner, and sudden death', () => {
    const clock = (maxRounds: number) => startMatch({ mode: 'clock', options: {}, names: ['Ann', 'Bob'], maxRounds })
    expect(calls(clock(1), [s(1), miss, miss, miss, miss, miss])).toEqual([
      { type: 'roundLimit', player: 'Ann' },
      { type: 'winner', winner: 'Ann' },
    ])
    expect(calls(clock(1), repeat(miss, 6))).toEqual([{ type: 'suddenDeath' }, { type: 'next', player: 'Ann' }])
  })

  it('calls an X01 leg won at the round limit, not a game shot', () => {
    const setup = startMatch({
      mode: 'x01',
      names: ['Ann', 'Bob'],
      options: { ...rules, legsToWinSet: 2 },
      maxRounds: 1,
    })
    expect(calls(setup, [t(20), t(20), t(20), s(1), s(1), s(1)])).toEqual([
      { type: 'roundLimit', player: 'Ann' },
      { type: 'next', player: 'Bob' },
    ])
  })

  it('names who throws next once the turn passes, in every mode', () => {
    expect(calls(x01(), [t(20), t(20)])).toEqual([])
    const cricket = startMatch({ mode: 'cricket', options: {}, names: ['Ann', 'Bob'] })
    expect(calls(cricket, repeat(t(20), 3))).toEqual([{ type: 'next', player: 'Bob' }])
    const teams = startMatch({ mode: 'cricket', options: {}, names: ['Ann', 'Bob', 'Cid', 'Dee'], teams: [0, 1, 0, 1] })
    expect(calls(teams, repeat(miss, 6))).toEqual([{ type: 'next', player: 'Cid' }])
  })

  it('does not name a player who plays alone', () => {
    const solo = startMatch({ mode: 'x01', names: ['Ann'], options: rules })
    expect(calls(solo, repeat(t(20), 3))).toEqual([{ type: 'visit', score: 180 }])
  })

  it('roars for a maximum or a win, gets excited from a ton, and sounds flat for a poor visit', () => {
    expect(mood({ type: 'visit', score: 180 })).toBe('roar')
    expect(mood({ type: 'gameShot' })).toBe('roar')
    expect(mood({ type: 'winner', winner: 'Ann' })).toBe('roar')
    expect(mood({ type: 'visit', score: 140 })).toBe('excited')
    expect(mood({ type: 'visit', score: 100 })).toBe('excited')
    expect(mood({ type: 'visit', score: 99 })).toBe('neutral')
    expect(mood({ type: 'visit', score: 30 })).toBe('neutral')
    expect(mood({ type: 'visit', score: 26 })).toBe('flat')
    expect(mood({ type: 'noScore' })).toBe('flat')
    expect(mood({ type: 'bust' })).toBe('flat')
    expect(mood({ type: 'require', player: 'Bob', remaining: 40 })).toBe('neutral')
    expect(mood({ type: 'killer', player: 'Ann' })).toBe('excited')
    expect(mood({ type: 'out', player: 'Bob' })).toBe('excited')
  })
})
