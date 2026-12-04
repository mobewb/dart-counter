import { describe, expect, it } from 'vitest'
import { startMatch } from '../match-setup'
import { PROTOCOL_VERSION, parseGuestMessage, parseHostMessage, toWire, type PartySnapshot } from './protocol'

const v = PROTOCOL_VERSION
const setup = startMatch({ mode: 'cricket', names: ['Ann', 'Bob'], options: {} })
const snapshot: PartySnapshot = {
  match: { id: 'm1', setup, darts: [{ segment: 20, multiplier: 3 }] },
  players: [
    { name: 'Ann', device: 'guest', online: true },
    { name: 'Bob', device: null, online: false },
  ],
  you: 0,
}

describe('guest messages', () => {
  it('reads the intents a guest sends', () => {
    expect(parseGuestMessage({ v, type: 'join', name: 'Ann', token: 't1' })).toEqual({
      ok: true,
      message: { type: 'join', name: 'Ann', token: 't1' },
    })
    expect(parseGuestMessage({ v, type: 'throw', dart: { segment: 25, multiplier: 2 } })).toEqual({
      ok: true,
      message: { type: 'throw', dart: { segment: 25, multiplier: 2 } },
    })
    expect(parseGuestMessage({ v, type: 'undo' })).toEqual({ ok: true, message: { type: 'undo' } })
  })

  it('stamps the protocol version on every message sent', () => {
    expect(toWire({ type: 'undo' })).toEqual({ v, type: 'undo' })
    expect(parseGuestMessage(toWire({ type: 'undo' })).ok).toBe(true)
  })

  it('tells a message from another protocol version apart from a malformed one', () => {
    expect(parseGuestMessage({ v: v + 1, type: 'undo' })).toEqual({ ok: false, error: 'versionMismatch' })
    expect(parseGuestMessage({ type: 'undo' })).toEqual({ ok: false, error: 'versionMismatch' })
    expect(parseGuestMessage('undo')).toEqual({ ok: false, error: 'malformed' })
    expect(parseGuestMessage(null)).toEqual({ ok: false, error: 'malformed' })
    expect(parseGuestMessage({ v, type: 'reset' })).toEqual({ ok: false, error: 'malformed' })
  })

  it('rejects intents missing their fields', () => {
    expect(parseGuestMessage({ v, type: 'join', name: 'Ann' }).ok).toBe(false)
    expect(parseGuestMessage({ v, type: 'join', name: '', token: 't1' }).ok).toBe(false)
    expect(parseGuestMessage({ v, type: 'throw', dart: { segment: 20 } }).ok).toBe(false)
    expect(parseGuestMessage({ v, type: 'throw', dart: { segment: 20, multiplier: 4 } }).ok).toBe(false)
    expect(parseGuestMessage({ v, type: 'throw', dart: { segment: 25, multiplier: 3 } }).ok).toBe(false)
    expect(parseGuestMessage({ v, type: 'throw', dart: { segment: 21, multiplier: 1 } }).ok).toBe(false)
  })
})

describe('host messages', () => {
  it('reads a snapshot, a rejection and a version mismatch', () => {
    expect(parseHostMessage(toWire({ type: 'snapshot', snapshot }))).toEqual({
      ok: true,
      message: { type: 'snapshot', snapshot },
    })
    expect(parseHostMessage({ v, type: 'rejected', reason: 'notYourTurn' })).toEqual({
      ok: true,
      message: { type: 'rejected', reason: 'notYourTurn' },
    })
  })

  it('reads the admin removing the guest, ending the party, and a full party', () => {
    expect(parseHostMessage(toWire({ type: 'removed', from: 'match' }))).toEqual({
      ok: true,
      message: { type: 'removed', from: 'match' },
    })
    expect(parseHostMessage({ v, type: 'removed', from: 'elsewhere' })).toEqual({ ok: false, error: 'malformed' })
    expect(parseHostMessage(toWire({ type: 'partyEnded' }))).toEqual({ ok: true, message: { type: 'partyEnded' } })
    expect(parseHostMessage({ v, type: 'rejected', reason: 'partyFull' })).toEqual({
      ok: true,
      message: { type: 'rejected', reason: 'partyFull' },
    })
  })

  it('rejects a snapshot whose player has an unknown device', () => {
    const players = [{ name: 'Ann', device: 'phone', online: true }]
    expect(parseHostMessage({ v, type: 'snapshot', snapshot: { ...snapshot, players } })).toEqual({
      ok: false,
      error: 'malformed',
    })
  })

  it('reads the version mismatch reply of a host on any protocol version', () => {
    expect(parseHostMessage({ v: 99, type: 'versionMismatch', version: 99 })).toEqual({
      ok: true,
      message: { type: 'versionMismatch', version: 99 },
    })
    expect(parseHostMessage({ v: 99, type: 'rejected', reason: 'notYourTurn' })).toEqual({
      ok: false,
      error: 'versionMismatch',
    })
  })

  it('reads a lobby snapshot, with no match yet', () => {
    const lobby = { ...snapshot, match: null, you: null }
    expect(parseHostMessage({ v, type: 'snapshot', snapshot: lobby })).toEqual({
      ok: true,
      message: { type: 'snapshot', snapshot: lobby },
    })
  })

  it('rejects a snapshot that is not one', () => {
    const broken = (patch: object) => parseHostMessage({ v, type: 'snapshot', snapshot: { ...snapshot, ...patch } }).ok
    expect(broken({ match: { id: 'm1', setup: { mode: 'golf' }, darts: [] } })).toBe(false)
    expect(broken({ match: { id: 'm1', setup, darts: [{ segment: 'x' }] } })).toBe(false)
    expect(broken({ match: { setup, darts: [] } })).toBe(false)
    expect(broken({ players: [{ name: 'Ann' }] })).toBe(false)
    expect(broken({ you: 'Ann' })).toBe(false)
    expect(parseHostMessage({ v, type: 'rejected', reason: 42 }).ok).toBe(false)
  })
})
