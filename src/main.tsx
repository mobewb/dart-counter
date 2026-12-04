import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { createIndexedDbRepository } from './infrastructure/indexeddb-repository'
import { createAppTransport } from './infrastructure/party/app-transport'
import { createLocalPartyStore } from './infrastructure/party/local-party-store'
import { registerServiceWorker } from './infrastructure/service-worker'
import './ui/styles.css'

registerServiceWorker()

const partyStore = createLocalPartyStore()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App
      repository={createIndexedDbRepository()}
      transport={createAppTransport({ store: partyStore })}
      partyStore={partyStore}
    />
  </StrictMode>,
)
