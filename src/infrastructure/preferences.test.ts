import { describe, expect, it } from 'vitest'
import { startMatch } from '../application/match-setup'
import type { HostedParty } from '../application/party/party-store'
import { createLocalPartyStore } from './party/local-party-store'
import {
  clearHostedParty,
  clearJoinedParty,
  DEFAULT_SETTINGS,
  loadEggs,
  loadHostedParty,
  loadJoinedParty,
  loadPartyNames,
  loadPartySound,
  partyToken,
  rememberPartyName,
  saveHostedParty,
  saveJoinedParty,
  savePartySound,
  loadLanguage,
  loadLastSetup,
  loadSettings,
  saveEggs,
  saveLanguage,
  saveLastSetup,
  saveSettings,
} from './preferences'

function memoryStore() {
  const data = new Map<string, string>()
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
  }
}

const failingStore = {
  getItem: (): string | null => {
    throw new Error('blocked')
  },
  setItem: () => {
    throw new Error('blocked')
  },
}

describe('preferences', () => {
  it('remembers the easter eggs found, and none where storage is blocked', () => {
    const store = memoryStore()
    expect(loadEggs(store)).toEqual([])
    saveEggs(['logo', 'konami'], store)
    expect(loadEggs(store)).toEqual(['logo', 'konami'])
    expect(loadEggs(failingStore)).toEqual([])
  })

  it('remembers a known language', () => {
    const store = memoryStore()
    expect(loadLanguage(['en', 'fr'], store)).toBeUndefined()
    saveLanguage('fr', store)
    expect(loadLanguage(['en', 'fr'], store)).toBe('fr')
  })

  it('ignores an unknown language', () => {
    const store = memoryStore()
    saveLanguage('de', store)
    expect(loadLanguage(['en', 'fr'], store)).toBeUndefined()
  })

  it('remembers the last setup', () => {
    const store = memoryStore()
    const setup = startMatch({ mode: 'cricket', options: {}, names: ['Ann', 'Bob'] })
    saveLastSetup(setup, store)
    expect(loadLastSetup(store)).toEqual(setup)
    const killer = startMatch({ mode: 'killer', options: { lives: 3 }, names: ['Ann', 'Bob'] })
    saveLastSetup(killer, store)
    expect(loadLastSetup(store)).toEqual(killer)
  })

  it('ignores a corrupted last setup', () => {
    const store = memoryStore()
    store.setItem('dart-counter:last-setup', '{not json')
    expect(loadLastSetup(store)).toBeUndefined()
    store.setItem('dart-counter:last-setup', JSON.stringify({ mode: 'darts-golf', names: [] }))
    expect(loadLastSetup(store)).toBeUndefined()
    store.setItem('dart-counter:last-setup', JSON.stringify({ mode: 'toString', names: [], config: {} }))
    expect(loadLastSetup(store)).toBeUndefined()
  })

  it('remembers sound and vibration settings, with defaults', () => {
    const store = memoryStore()
    expect(loadSettings(store)).toEqual({ caller: false, haptics: true })
    saveSettings({ caller: true, haptics: false }, store)
    expect(loadSettings(store)).toEqual({ caller: true, haptics: false })
    store.setItem('dart-counter:settings', '{"caller":"yes"}')
    expect(loadSettings(store)).toEqual(DEFAULT_SETTINGS)
  })

  it('keeps working when storage is blocked', () => {
    expect(() => saveLanguage('fr', failingStore)).not.toThrow()
    expect(loadLanguage(['en', 'fr'], failingStore)).toBeUndefined()
    expect(loadLastSetup(failingStore)).toBeUndefined()
    expect(loadSettings(failingStore)).toEqual(DEFAULT_SETTINGS)
  })
})

describe('party preferences', () => {
  it('keeps one player token per device, made on first use', () => {
    const store = memoryStore()
    const token = partyToken(store)
    expect(token).toMatch(/^[0-9a-f-]{36}$/)
    expect(partyToken(store)).toBe(token)
    expect(partyToken(memoryStore())).not.toBe(token)
  })

  it('still gives a token where storage is blocked', () => {
    expect(partyToken(failingStore)).not.toBe('')
  })

  it('remembers the names used in parties, the latest first, without repeats', () => {
    const store = memoryStore()
    expect(loadPartyNames(store)).toEqual([])
    rememberPartyName('Ann', store)
    rememberPartyName('Bob', store)
    rememberPartyName(' ann ', store)
    expect(loadPartyNames(store)).toEqual(['ann', 'Bob'])
    expect(loadPartyNames(failingStore)).toEqual([])
  })

  it('keeps the party this phone hosts over a reload, until it ends', () => {
    const store = memoryStore()
    expect(loadHostedParty(store)).toBeUndefined()
    const lobby = {
      code: 'ABC234',
      phase: 'lobby',
      players: [
        { name: 'Max', device: 'host', online: true },
        { name: 'Ann', device: 'guest', online: false },
      ],
      bindings: { t: 1 },
      removed: { gone: 'lobby' },
    } satisfies HostedParty
    saveHostedParty(lobby, store)
    expect(loadHostedParty(store)).toEqual(lobby)
    const match = {
      code: 'ABC234',
      phase: 'match',
      matchId: 'm1',
      bindings: { t: 1 },
      removed: { gone: 'match' },
      admin: 'Max',
    } satisfies HostedParty
    saveHostedParty(match, store)
    expect(loadHostedParty(store)).toEqual(match)
    clearHostedParty(store)
    expect(loadHostedParty(store)).toBeUndefined()
    expect(loadHostedParty(failingStore)).toBeUndefined()
  })

  it('keeps the secret of the room this phone hosts with its party, until the party ends', () => {
    const phone = memoryStore()
    const before = createLocalPartyStore(phone)
    expect(before.roomSecret('ABC234')).toBeUndefined()
    before.saveRoomSecret('ABC234', 's1')
    before.saveRoomSecret('ABC234', 's2')

    const reloaded = createLocalPartyStore(phone)
    expect(reloaded.roomSecret('ABC234')).toBe('s2')
    expect(reloaded.roomSecret('XYZ789')).toBeUndefined()
    reloaded.clearHosted()
    expect(reloaded.roomSecret('ABC234')).toBeUndefined()
    expect(createLocalPartyStore(failingStore).roomSecret('ABC234')).toBeUndefined()
  })

  it('reads a hosted party saved before removed phones were kept as having none', () => {
    const store = memoryStore()
    store.setItem(
      'dart-counter:hosted-party',
      JSON.stringify({ code: 'ABC234', phase: 'match', matchId: 'm1', bindings: { t: 1 }, admin: null }),
    )
    expect(loadHostedParty(store)).toEqual({
      code: 'ABC234',
      phase: 'match',
      matchId: 'm1',
      bindings: { t: 1 },
      removed: {},
      admin: null,
    })
  })

  it('forgets a hosted party it cannot read', () => {
    const store = memoryStore()
    store.setItem(
      'dart-counter:hosted-party',
      JSON.stringify({ code: 'ABC234', phase: 'match', bindings: { t: 'one' } }),
    )
    expect(loadHostedParty(store)).toBeUndefined()
  })

  it('keeps the party this phone joined, to join it again on a reload, until it leaves', () => {
    const store = memoryStore()
    expect(loadJoinedParty(store)).toBeUndefined()
    saveJoinedParty({ code: 'ABC234', name: 'Ann' }, store)
    expect(loadJoinedParty(store)).toEqual({ code: 'ABC234', name: 'Ann' })
    clearJoinedParty(store)
    expect(loadJoinedParty(store)).toBeUndefined()
  })

  it("remembers whether a guest's phone has the sound on, off by default", () => {
    const store = memoryStore()
    expect(loadPartySound(store)).toBe(false)
    savePartySound(true, store)
    expect(loadPartySound(store)).toBe(true)
    savePartySound(false, store)
    expect(loadPartySound(store)).toBe(false)
    expect(loadPartySound(failingStore)).toBe(false)
  })
})
