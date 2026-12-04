import { isValidDart, type Dart } from '../../domain'
import { parseSetup, type MatchSetup } from '../modes'

/**
 * The party protocol between the host and its guests. Bump it on any change
 * a device on the previous version could not read: guests on another version
 * are told to reload instead of joining.
 */
export const PROTOCOL_VERSION = 1

/** Whose phone enters a player's darts: the host's (the admin's own player), a guest's, or none (the admin does). */
export type PlayerDevice = 'host' | 'guest' | null

/** A player of the party, by player index. */
export interface PartyPlayer {
  name: string
  device: PlayerDevice
  /** The phone is connected: always for the host, never for no device. */
  online: boolean
}

/** The match the host keeps: its config and dart log (ADR-001), under the id every device saves it as. */
export interface SnapshotMatch {
  id: string
  setup: MatchSetup
  darts: Dart[]
}

/** Everything a guest needs to show the party, sent whole after every change. */
export interface PartySnapshot {
  /** Null while the party is in the lobby. */
  match: SnapshotMatch | null
  players: PartyPlayer[]
  /** The player the receiving guest is bound to; null for a spectator. */
  you: number | null
}

/** Why the host turned an intent down. */
export type RejectReason = 'notJoined' | 'nameTaken' | 'partyFull' | 'notYourTurn' | 'invalidDart' | 'cannotUndo'
const REJECT_REASONS: readonly string[] = [
  'notJoined',
  'nameTaken',
  'partyFull',
  'notYourTurn',
  'invalidDart',
  'cannotUndo',
] satisfies RejectReason[]

/** Where the admin removed a guest's phone: the lobby takes its player off, the match keeps them. */
export type RemovedFrom = 'lobby' | 'match'

/** Intents: what a guest asks the host to do. Guests never send state. */
export type GuestMessage =
  | { type: 'join'; name: string; token: string }
  | { type: 'throw'; dart: Dart }
  | { type: 'undo' }

export type HostMessage =
  | { type: 'snapshot'; snapshot: PartySnapshot }
  | { type: 'rejected'; reason: RejectReason }
  /** Sent to a device on another protocol version. Its shape never changes, so any version can read it. */
  | { type: 'versionMismatch'; version: number }
  /**
   * The admin removed this guest's player (in the lobby) or unbound their
   * phone (mid-match), now or while it was offline; the host drops it next.
   */
  | { type: 'removed'; from: RemovedFrom }
  /** The admin ended the party; the host closes the room next. */
  | { type: 'partyEnded' }

export type Wire<M> = M & { v: number }

/** A message as sent: stamped with the protocol version. */
export const toWire = <M extends GuestMessage | HostMessage>(message: M): Wire<M> => ({
  v: PROTOCOL_VERSION,
  ...message,
})

export type Parsed<M> = { ok: true; message: M } | { ok: false; error: 'versionMismatch' | 'malformed' }

type Fields = Record<string, unknown>

const isObject = (value: unknown): value is Fields => typeof value === 'object' && value !== null
const malformed = { ok: false, error: 'malformed' } as const
const ok = <M>(message: M): Parsed<M> => ({ ok: true, message })

function parseDart(value: unknown): Dart | undefined {
  if (!isObject(value)) return undefined
  const { segment, multiplier } = value
  if (typeof segment !== 'number' || (multiplier !== 1 && multiplier !== 2 && multiplier !== 3)) return undefined
  const dart = { segment, multiplier } as const
  return isValidDart(dart) ? dart : undefined
}

function parseDarts(value: unknown): Dart[] | undefined {
  if (!Array.isArray(value)) return undefined
  const darts = value.map(parseDart)
  return darts.every((dart) => dart !== undefined) ? (darts as Dart[]) : undefined
}

function parseMatch(value: unknown): SnapshotMatch | null | undefined {
  if (value === null) return null
  if (!isObject(value) || typeof value.id !== 'string') return undefined
  const setup = parseSetup(value.setup)
  const darts = parseDarts(value.darts)
  return setup && darts ? { id: value.id, setup, darts } : undefined
}

function parsePlayer(value: unknown): PartyPlayer | undefined {
  if (!isObject(value)) return undefined
  const { name, device, online } = value
  const validDevice = device === 'host' || device === 'guest' || device === null
  return typeof name === 'string' && validDevice && typeof online === 'boolean' ? { name, device, online } : undefined
}

function parseSnapshot(value: unknown): PartySnapshot | undefined {
  if (!isObject(value) || !Array.isArray(value.players)) return undefined
  const match = parseMatch(value.match)
  const players = value.players.map(parsePlayer)
  const { you } = value
  const validYou = you === null || (Number.isInteger(you) && (you as number) >= 0)
  if (match === undefined || !players.every((p) => p !== undefined) || !validYou) return undefined
  return { match, players: players as PartyPlayer[], you: you as number | null }
}

/** Checks the version, then the shape, of a message from the wire. */
function parseWire<M>(value: unknown, read: (fields: Fields) => M | undefined): Parsed<M> {
  if (!isObject(value) || typeof value.type !== 'string') return malformed
  if (value.v !== PROTOCOL_VERSION) return { ok: false, error: 'versionMismatch' }
  const message = read(value)
  return message ? ok(message) : malformed
}

/** An intent from a guest, as the host receives it. */
export function parseGuestMessage(value: unknown): Parsed<GuestMessage> {
  return parseWire<GuestMessage>(value, ({ type, name, token, dart }) => {
    if (type === 'join')
      return typeof name === 'string' && name.trim() !== '' && typeof token === 'string' && token !== ''
        ? { type, name, token }
        : undefined
    if (type === 'throw') {
      const parsed = parseDart(dart)
      return parsed && { type, dart: parsed }
    }
    if (type === 'undo') return { type }
    return undefined
  })
}

/** A message from the host, as a guest receives it. */
export function parseHostMessage(value: unknown): Parsed<HostMessage> {
  if (isObject(value) && value.type === 'versionMismatch' && Number.isInteger(value.version)) {
    return ok({ type: 'versionMismatch', version: value.version as number })
  }
  return parseWire<HostMessage>(value, ({ type, snapshot, reason, from }) => {
    if (type === 'snapshot') {
      const parsed = parseSnapshot(snapshot)
      return parsed && { type, snapshot: parsed }
    }
    if (type === 'removed') return from === 'lobby' || from === 'match' ? { type, from } : undefined
    if (type === 'partyEnded') return { type }
    if (type === 'rejected')
      return typeof reason === 'string' && REJECT_REASONS.includes(reason)
        ? { type, reason: reason as RejectReason }
        : undefined
    return undefined
  })
}
