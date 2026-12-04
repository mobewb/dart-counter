import {
  PROTOCOL_VERSION,
  parseGuestMessage,
  toWire,
  type GuestMessage,
  type HostMessage,
  type RejectReason,
} from './protocol'
import type { HostLink, PeerId, Unsubscribe } from './transport'

/** The plumbing the party's services (lobby, host, guest) share. */

/** A service's listeners, for React's useSyncExternalStore: `notify` calls each after every change. */
export function createListeners() {
  const listeners = new Set<() => void>()
  return {
    subscribe(listener: () => void): Unsubscribe {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    notify: () => listeners.forEach((listener) => listener()),
  }
}

/** Sends one guest's phone a message from the host. */
export const replyOver = (link: HostLink) => (peer: PeerId, message: HostMessage) => link.send(peer, toWire(message))

/**
 * Follows the guests' messages on `link`: a phone on another protocol
 * version is told so, the others' messages go to `handle`, and the reason it
 * turns one down, if any, goes back to the phone.
 */
export function onGuestMessages(
  link: HostLink,
  handle: (peer: PeerId, message: GuestMessage) => RejectReason | undefined,
): Unsubscribe {
  const reply = replyOver(link)
  return link.onMessage((peer, raw) => {
    const parsed = parseGuestMessage(raw)
    if (!parsed.ok) {
      if (parsed.error === 'versionMismatch') reply(peer, { type: 'versionMismatch', version: PROTOCOL_VERSION })
      return
    }
    const reason = handle(peer, parsed.message)
    if (reason) reply(peer, { type: 'rejected', reason })
  })
}
