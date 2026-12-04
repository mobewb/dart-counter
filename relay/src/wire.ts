/*
 * The relay's wire format, shared by the Worker and the app's WebSocket
 * adapter. A host connects to `/rooms/<CODE>/host` (with `?secret=` to take
 * its room back), a guest to `/rooms/<CODE>/guest`. Frames are JSON; the
 * party's own messages travel inside them as `data`, a string the relay
 * never reads.
 */

/** From the relay to a host. */
export type ToHost =
  | { t: 'opened'; secret: string }
  | { t: 'connect'; peer: string }
  | { t: 'message'; peer: string; data: string }
  | { t: 'disconnect'; peer: string }
  | { t: 'refused'; reason: 'tooBig' }
  | { t: 'closed'; reason: 'replaced' | 'roomClosed' | 'stale' }

/** From a host to the relay. */
export type FromHost = { t: 'send'; peer: string; data: string } | { t: 'drop'; peer: string } | { t: 'close' }

/** From the relay to a guest. */
export type ToGuest =
  | { t: 'joined' }
  | { t: 'message'; data: string }
  | { t: 'refused'; reason: 'tooBig' }
  | { t: 'closed'; reason: 'hostGone' | 'dropped' | 'roomClosed' | 'stale' }

/** From a guest to the relay. */
export type FromGuest = { t: 'send'; data: string }

/**
 * Why the relay closed a connection: WebSocket close codes of the application
 * range. Before closing a connection it let in, the relay also sends a
 * `closed` frame, which reaches the other end sooner than the close itself.
 */
export const CLOSE = {
  /** A host asked for a code another host holds. */
  roomTaken: 4000,
  /** A guest asked for a room with no host. */
  unreachable: 4001,
  /** A guest asked for a room that has as many guests as it takes. */
  roomFull: 4002,
  /** The guest's host dropped, or another connection took the room back. */
  hostGone: 4003,
  /** The host dropped this guest. */
  dropped: 4004,
  /** The host ended the room. */
  roomClosed: 4005,
  /** The host's room was taken back with its secret, from another connection. */
  replaced: 4006,
  /** The connection went silent, as a phone asleep: it sent no ping for too long. */
  stale: 4007,
} as const

/**
 * The keepalive: every connection sends PING, a bare string rather than a
 * frame, every few seconds, and the relay answers PONG without waking the
 * room. A connection silent for longer than the relay's STALE_MS is closed
 * as gone; one that hears nothing, not even a PONG, for as long closes itself.
 */
export const PING = 'ping'
export const PONG = 'pong'

/** Letters and digits that can't be misread: no 0/O, 1/I/L. The app draws room codes from them too. */
export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
export const ROOM_CODE_LENGTH = 6
export const ROOM_CODE = new RegExp(`^[${ROOM_CODE_ALPHABET}]{${ROOM_CODE_LENGTH}}$`)
