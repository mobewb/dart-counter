/**
 * The party transport port: how the host and its guests' phones reach each
 * other. Messages are opaque here (`unknown`); the protocol reads them.
 * Adapters live in infrastructure: an in-memory/BroadcastChannel fake for
 * tests, and a WebSocket adapter to our relay (relay/) for real phones.
 */

/** An opaque id the transport gives each guest connection. A reconnecting guest gets a new one. */
export type PeerId = string

export type Unsubscribe = () => void

/** The host's end of a room. */
export interface HostLink {
  readonly code: string
  send(peer: PeerId, message: unknown): void
  onConnect(listener: (peer: PeerId) => void): Unsubscribe
  onMessage(listener: (peer: PeerId, message: unknown) => void): Unsubscribe
  onDisconnect(listener: (peer: PeerId) => void): Unsubscribe
  /**
   * The room is lost for good: another connection took it back with its
   * secret, or the transport could not take it back after a drop. Nothing
   * comes through the link any more; the code is no longer this host's.
   */
  onLost(listener: () => void): Unsubscribe
  /** Drops one guest's connection. */
  disconnect(peer: PeerId): void
  /** Ends the room: every guest is disconnected and the code is free again. */
  close(): void
}

/** A guest's connection to a host. */
export interface GuestLink {
  send(message: unknown): void
  onMessage(listener: (message: unknown) => void): Unsubscribe
  /** The host closed the room, dropped this guest, or became unreachable. */
  onDisconnect(listener: () => void): Unsubscribe
  close(): void
}

export interface HostOptions {
  reclaim?: boolean
}

export interface PartyTransport {
  /**
   * Opens a room under `code`. Fails with `roomTaken` if another host holds it.
   * With `reclaim`, the code is this host's own from before a reload: the
   * transport takes it back with the room secret it kept, while the room
   * waits for its dropped host, even from a host connection still open; it
   * fails with `roomTaken` without the right secret. Once open, a dropped
   * connection is taken back the same way (see HostLink.onLost).
   */
  host(code: string, options?: HostOptions): Promise<HostLink>
  /**
   * Connects to the room under `code`. Fails with `unreachable` if no host
   * answers, or `roomFull` if the room has as many guests as it takes.
   */
  join(code: string): Promise<GuestLink>
}

/** `unavailable`: this build of the app has no party network at all (no relay). */
export type TransportFailure = 'roomTaken' | 'roomFull' | 'unreachable' | 'unavailable'

export type TransportError = Error & { failure: TransportFailure }

export function transportError(failure: TransportFailure): TransportError {
  return Object.assign(new Error(`Party transport: ${failure}`), { failure })
}

export function isTransportError(error: unknown, failure?: TransportFailure): error is TransportError {
  return error instanceof Error && 'failure' in error && (failure === undefined || error.failure === failure)
}
