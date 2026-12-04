import type { PartyStore } from '../../application/party/party-store'
import type { PartyTransport } from '../../application/party/transport'
import { STORAGE_NAME } from '../storage-name'
import { createBroadcastChannelTransport } from './broadcast-channel-transport'
import { createWebSocketTransport } from './websocket-transport'

/**
 * Set on the page, before the app loads, by the browser tests only: their
 * phones talk over BroadcastChannel (bridged across browser contexts by the
 * tests), so CI never contacts the relay.
 */
export const TEST_TRANSPORT_FLAG = '__dartCounterTestTransport'

/**
 * The relay the app runs parties over, chosen at build time: VITE_RELAY_URL
 * (`wss://…` in the deployed builds, see the Pages workflow), else the local
 * relay of `npm run relay:dev`.
 */
export const RELAY_URL: string = import.meta.env.VITE_RELAY_URL || 'ws://localhost:8787'

interface Options {
  relayUrl?: string
  /** Where the host keeps its room secret, with its hosted party, to take its room back after a reload. */
  store: PartyStore
  /** Where the browser tests set their flag; the page by default. */
  scope?: object
}

/** The transport the app runs parties over: our relay, or the tests' fake when they ask for it. */
export function createAppTransport({ relayUrl = RELAY_URL, store, scope = globalThis }: Options): PartyTransport {
  if (TEST_TRANSPORT_FLAG in scope)
    return createBroadcastChannelTransport({ namespace: `${STORAGE_NAME}-party`, timeout: 1_000, heartbeat: 500 })
  return createWebSocketTransport({
    url: relayUrl,
    secrets: { get: (code) => store.roomSecret(code), set: (code, secret) => store.saveRoomSecret(code, secret) },
  })
}
