import { parseSetup, type MatchSetup } from '../application/modes'
import { sameName, type Bindings, type Removed } from '../application/party/bindings'
import type { HostedParty, JoinedParty } from '../application/party/party-store'
import type { PartyPlayer } from '../application/party/protocol'
import { STORAGE_NAME } from './storage-name'

/** Small per-device preferences, kept in localStorage. */
export type KeyValueStore = Pick<Storage, 'getItem' | 'setItem'>

const LANG = `${STORAGE_NAME}:lang`
const LAST_SETUP = `${STORAGE_NAME}:last-setup`
const SETTINGS = `${STORAGE_NAME}:settings`

/** localStorage, or undefined where it is blocked (some private modes). */
export function defaultStore(): KeyValueStore | undefined {
  try {
    return globalThis.localStorage
  } catch {
    return undefined
  }
}

function read(store: KeyValueStore | undefined, key: string): string | null {
  try {
    return store?.getItem(key) ?? null
  } catch {
    return null
  }
}

function write(store: KeyValueStore | undefined, key: string, value: string): void {
  try {
    store?.setItem(key, value)
  } catch {
    // Storage full or blocked: preferences are a convenience, not required.
  }
}

export function loadLanguage<Lang extends string>(known: readonly Lang[], store = defaultStore()): Lang | undefined {
  const lang = read(store, LANG)
  return known.find((l) => l === lang)
}

export function saveLanguage(lang: string, store = defaultStore()): void {
  write(store, LANG, lang)
}

/** The setup of the last match started, used to pre-fill the setup screen. */
export function loadLastSetup(store = defaultStore()): MatchSetup | undefined {
  try {
    return parseSetup(JSON.parse(read(store, LAST_SETUP) ?? 'null'))
  } catch {
    return undefined
  }
}

export function saveLastSetup(setup: MatchSetup, store = defaultStore()): void {
  write(store, LAST_SETUP, JSON.stringify(setup))
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** The stored JSON value under `key`; null when absent or unreadable. */
function readJson(store: KeyValueStore | undefined, key: string): unknown {
  try {
    return JSON.parse(read(store, key) ?? 'null')
  } catch {
    return null
  }
}

/** The strings of the stored array under `key`; empty when absent or unreadable. */
function readStrings(store: KeyValueStore | undefined, key: string): string[] {
  const saved = readJson(store, key)
  return Array.isArray(saved) ? saved.filter((item): item is string => typeof item === 'string') : []
}

/** Sound and touch feedback during a match. */
export interface Settings {
  /** Spoken calls: visit scores, busts, what a player requires. */
  caller: boolean
  /** A short vibration on each dart, a pattern on a bust or a win. */
  haptics: boolean
}

/** A talking phone in a pub is opt-in; a light tick is not. */
export const DEFAULT_SETTINGS: Settings = { caller: false, haptics: true }

export function loadSettings(store = defaultStore()): Settings {
  const saved = readJson(store, SETTINGS)
  const flag = (key: keyof Settings) =>
    isRecord(saved) && typeof saved[key] === 'boolean' ? saved[key] : DEFAULT_SETTINGS[key]
  return { caller: flag('caller'), haptics: flag('haptics') }
}

export function saveSettings(settings: Settings, store = defaultStore()): void {
  write(store, SETTINGS, JSON.stringify(settings))
}

const EGGS = `${STORAGE_NAME}:eggs`

/** The easter eggs found on this device, by id. */
export function loadEggs(store = defaultStore()): string[] {
  return readStrings(store, EGGS)
}

export function saveEggs(eggs: readonly string[], store = defaultStore()): void {
  write(store, EGGS, JSON.stringify(eggs))
}

const PARTY_TOKEN = `${STORAGE_NAME}:party-token`
const PARTY_NAMES = `${STORAGE_NAME}:party-names`
const MAX_PARTY_NAMES = 5

/** This device's player token in parties: joining again with it gives back the same player. Made on first use. */
export function partyToken(store = defaultStore()): string {
  const saved = read(store, PARTY_TOKEN)
  if (saved) return saved
  const token = crypto.randomUUID()
  write(store, PARTY_TOKEN, token)
  return token
}

/** The names this device joined or hosted parties under, the latest first. */
export function loadPartyNames(store = defaultStore()): string[] {
  return readStrings(store, PARTY_NAMES)
}

export function rememberPartyName(name: string, store = defaultStore()): void {
  const trimmed = name.trim()
  if (!trimmed) return
  const others = loadPartyNames(store).filter((known) => !sameName(known, trimmed))
  write(store, PARTY_NAMES, JSON.stringify([trimmed, ...others].slice(0, MAX_PARTY_NAMES)))
}

const HOSTED_PARTY = `${STORAGE_NAME}:hosted-party`
const HOSTED_ROOM_SECRET = `${STORAGE_NAME}:hosted-room-secret`
const JOINED_PARTY = `${STORAGE_NAME}:joined-party`

const isBindings = (value: unknown): value is Bindings =>
  isRecord(value) && Object.values(value).every((player) => Number.isInteger(player))
const isPartyPlayer = (value: unknown): value is PartyPlayer =>
  isRecord(value) &&
  typeof value.name === 'string' &&
  (value.device === 'host' || value.device === 'guest' || value.device === null) &&
  typeof value.online === 'boolean'

const isRemoved = (value: unknown): value is Removed =>
  isRecord(value) && Object.values(value).every((from) => from === 'lobby' || from === 'match')

/** The party this phone hosts, kept over a reload; undefined if none, or unreadable. */
export function loadHostedParty(store = defaultStore()): HostedParty | undefined {
  const saved = readJson(store, HOSTED_PARTY)
  if (!isRecord(saved) || typeof saved.code !== 'string' || !isBindings(saved.bindings)) return undefined
  const { code, bindings } = saved
  const removed = isRemoved(saved.removed) ? saved.removed : {}
  if (saved.phase === 'lobby' && Array.isArray(saved.players) && saved.players.every(isPartyPlayer))
    return { code, phase: 'lobby', players: saved.players, bindings, removed }
  if (saved.phase === 'match' && typeof saved.matchId === 'string')
    return {
      code,
      phase: 'match',
      matchId: saved.matchId,
      bindings,
      removed,
      admin: typeof saved.admin === 'string' ? saved.admin : null,
    }
  return undefined
}

export function saveHostedParty(party: HostedParty, store = defaultStore()): void {
  write(store, HOSTED_PARTY, JSON.stringify(party))
}

export function clearHostedParty(store = defaultStore()): void {
  write(store, HOSTED_PARTY, 'null')
  write(store, HOSTED_ROOM_SECRET, 'null')
}

/** The relay's secret for the room `code` this phone hosts, kept with its party; undefined if none, or another room's. */
export function loadRoomSecret(code: string, store = defaultStore()): string | undefined {
  const saved = readJson(store, HOSTED_ROOM_SECRET)
  return isRecord(saved) && saved.code === code && typeof saved.secret === 'string' ? saved.secret : undefined
}

export function saveRoomSecret(code: string, secret: string, store = defaultStore()): void {
  write(store, HOSTED_ROOM_SECRET, JSON.stringify({ code, secret }))
}

export function loadJoinedParty(store = defaultStore()): JoinedParty | undefined {
  const saved = readJson(store, JOINED_PARTY)
  return isRecord(saved) && typeof saved.code === 'string' && typeof saved.name === 'string'
    ? { code: saved.code, name: saved.name }
    : undefined
}

export function saveJoinedParty(party: JoinedParty, store = defaultStore()): void {
  write(store, JOINED_PARTY, JSON.stringify(party))
}

export function clearJoinedParty(store = defaultStore()): void {
  write(store, JOINED_PARTY, 'null')
}

const PARTY_SOUND = `${STORAGE_NAME}:party-sound`

/** Whether the caller and buzzes are on, on this phone as a guest; off unless turned on here. */
export function loadPartySound(store = defaultStore()): boolean {
  return read(store, PARTY_SOUND) === 'on'
}

export function savePartySound(on: boolean, store = defaultStore()): void {
  write(store, PARTY_SOUND, on ? 'on' : 'off')
}
