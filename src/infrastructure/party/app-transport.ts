import type { PartyTransport } from '../../application/party/transport'
import { STORAGE_NAME } from '../storage-name'
import { createBroadcastChannelTransport } from './broadcast-channel-transport'
import { createPeerJsTransport } from './peerjs-transport'

/**
 * Set on the page, before the app loads, by the browser tests only: their
 * phones talk over BroadcastChannel (bridged across browser contexts by the
 * tests), so CI never contacts the PeerJS cloud.
 */
export const TEST_TRANSPORT_FLAG = '__dartCounterTestTransport'

/** The transport the app runs parties over: PeerJS, or the tests' fake when they ask for it. */
export function createAppTransport(scope: object = globalThis): PartyTransport {
  if (TEST_TRANSPORT_FLAG in scope)
    return createBroadcastChannelTransport({ namespace: `${STORAGE_NAME}-party`, timeout: 1_000, heartbeat: 500 })
  return createPeerJsTransport()
}
