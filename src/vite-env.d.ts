/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Prefix of the browser storage names; see infrastructure/storage-name.ts. */
  readonly VITE_STORAGE_NAME?: string
  /** The party relay's WebSocket URL, e.g. `wss://dart-counter-relay.<subdomain>.workers.dev`; see infrastructure/party/app-transport.ts. */
  readonly VITE_RELAY_URL?: string
}
