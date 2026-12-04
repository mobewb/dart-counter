import { describe, expect, it } from 'vitest'
// The in-memory transport and storage are the ports' test doubles, as fake-indexeddb is the repository's.
import { createLocalPartyStore } from '../../infrastructure/party/local-party-store'
import { createMemoryTransport } from '../../infrastructure/party/memory-transport'
import { guestParty } from './guest'
import { leaveJoinedParty, rememberJoinedParty, rejoinName } from './joining'
import { hostLobby } from './lobby'

function memoryStorage() {
  const data = new Map<string, string>()
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
  }
}

/** Lets every message in flight arrive. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

const CODE = 'ABC234'

/** Ann joins Max's lobby from her phone, which remembers the party. */
async function annJoins() {
  const transport = createMemoryTransport()
  const lobby = hostLobby(await transport.host(CODE), { admin: 'Max' })
  const store = createLocalPartyStore(memoryStorage())
  const guest = guestParty(await transport.join(CODE), { name: 'Ann', token: store.token() })
  rememberJoinedParty(guest, store, { code: CODE, name: 'Ann' })
  await settle()
  return { lobby, store, guest }
}

describe("the party a guest's phone joined", () => {
  it("is joined again under the same name, from that party's link only", async () => {
    const { store } = await annJoins()
    expect(rejoinName(store, CODE)).toBe('Ann')
    expect(rejoinName(store, 'XYZ789')).toBeUndefined()
    expect(rejoinName(store, null)).toBeUndefined()
  })

  it('is forgotten once the admin removes the phone', async () => {
    const { lobby, store } = await annJoins()
    lobby.removePlayer(1)
    await settle()
    expect(rejoinName(store, CODE)).toBeUndefined()
  })

  it('is forgotten once the admin ends the party', async () => {
    const { lobby, store } = await annJoins()
    lobby.close()
    await settle()
    expect(rejoinName(store, CODE)).toBeUndefined()
  })

  it('is forgotten when the guest leaves', async () => {
    const { store } = await annJoins()
    leaveJoinedParty(store)
    expect(rejoinName(store, CODE)).toBeUndefined()
  })
})
