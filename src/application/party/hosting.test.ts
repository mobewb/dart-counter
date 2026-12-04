import { describe, expect, it, vi } from 'vitest'
// The in-memory transport and storage are the ports' test doubles, as fake-indexeddb is the repository's.
import { createLocalPartyStore } from '../../infrastructure/party/local-party-store'
import { createMemoryTransport } from '../../infrastructure/party/memory-transport'
import type { CurrentMatch, FinishedMatch, MatchRepository } from '../match-repository'
import { newCurrentMatch } from '../match-persistence'
import { startMatch } from '../match-setup'
import { guestParty } from './guest'
import type { HostLink } from './transport'
import {
  endHostedParty,
  hostedLobby,
  startHostedMatch,
  hostsSavedLobby,
  openLobbyRoom,
  reopenHostedMatch,
} from './hosting'

function memoryRepository(): MatchRepository {
  let current: CurrentMatch | undefined
  const history = new Map<string, FinishedMatch>()
  return {
    loadCurrent: async () => current,
    saveCurrent: async (match) => void (current = match),
    clearCurrent: async () => void (current = undefined),
    saveFinished: async (match) => void history.set(match.id, match),
    removeFinished: async (id) => void history.delete(id),
    listFinished: async () => [...history.values()],
  }
}

function memoryStorage() {
  const data = new Map<string, string>()
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
  }
}

/** A host link whose room the test can lose, as when another connection takes it back. */
function losable(link: HostLink): { link: HostLink; lose: () => void } {
  const lost = new Set<() => void>()
  return {
    link: { ...link, onLost: (listener) => (lost.add(listener), () => void lost.delete(listener)) },
    lose: () => lost.forEach((listener) => listener()),
  }
}

/** Lets every message in flight arrive. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

const CODE = 'ABC234'
const clock = startMatch({ mode: 'clock', names: ['Ann', 'Bob'], options: {} })

/** Max hosts a match between Ann and Bob, each on their own phone; the host's page may then reload. */
async function hostedMatch() {
  const transport = createMemoryTransport()
  const repository = memoryRepository()
  const store = createLocalPartyStore(memoryStorage())
  const current = newCurrentMatch(clock, 0, 'm1')
  const { link, lose } = losable(await transport.host(CODE))
  const party = startHostedMatch(link, store, {
    repository,
    current,
    bindings: { 'token-Ann': 0, 'token-Bob': 1 },
    admin: 'Max',
  })
  const join = async (name: string) => {
    const guest = guestParty(await transport.join(CODE), { name, token: `token-${name}` })
    await settle()
    return guest
  }
  /** The host's page goes, and the app opens again: the saved party, under the same room code. */
  const reload = async () => {
    link.close()
    return reopenHostedMatch(transport, store, { repository, current })
  }
  return { party, store, join, reload, lose }
}

describe('a hosted match over a reload', () => {
  it("comes back under the same code, with each guest's phone given back its player", async () => {
    const { join, reload } = await hostedMatch()
    const reopened = await reload()
    expect(reopened?.admin).toBe('Max')
    expect(reopened?.party.getState().bindings).toEqual({ 'token-Ann': 0, 'token-Bob': 1 })
    expect((await join('Ann')).getState()).toMatchObject({ status: 'joined', you: 0 })
  })

  it('does not take a removed phone back after a reload', async () => {
    const { party, join, reload } = await hostedMatch()
    party.removePlayer(0)
    const reopened = await reload()
    expect(reopened?.party.getState().bindings).toEqual({ 'token-Bob': 1 })
    expect((await join('Ann')).getState()).toMatchObject({ status: 'removed', removedFrom: 'match' })
    expect((await join('Bob')).getState().you).toBe(1)
  })

  it('is not reopened once the admin ended the party, which every guest is told', async () => {
    const { party, store, join, reload } = await hostedMatch()
    const ann = await join('Ann')
    endHostedParty(party, store)
    await settle()
    expect(ann.getState().status).toBe('ended')
    expect(await reload()).toBeNull()
  })

  it('goes on alone once its room is lost, and is not reopened after a reload', async () => {
    const { party, store, lose, reload } = await hostedMatch()
    const lost = vi.fn<() => void>()
    party.onLost(lost)
    lose()
    expect(lost).toHaveBeenCalledOnce()
    expect(store.hosted()).toBeUndefined()
    expect(await reload()).toBeNull()
  })

  it('goes on alone when the room cannot be opened again', async () => {
    const { store } = await hostedMatch()
    const unreachable = { host: vi.fn(() => Promise.reject(new Error('unreachable'))), join: vi.fn() }
    expect(
      await reopenHostedMatch(unreachable, store, {
        repository: memoryRepository(),
        current: newCurrentMatch(clock, 0, 'm1'),
      }),
    ).toBeNull()
    expect(store.hosted()).toBeUndefined()
  })
})

describe('a hosted lobby over a reload', () => {
  it('keeps out a phone the admin removed while it was offline', async () => {
    const transport = createMemoryTransport()
    const store = createLocalPartyStore(memoryStorage())
    const first = await openLobbyRoom(transport, store)
    const lobby = hostedLobby(first.link, store, { admin: 'Max' })
    const ann = guestParty(await transport.join(first.link.code), { name: 'Ann', token: 'token-Ann' })
    await settle()
    ann.close()
    await settle()
    lobby.removePlayer(1)
    first.link.close()

    const { link, restore } = await openLobbyRoom(transport, store)
    const after = hostedLobby(link, store, { admin: 'Max', restore })
    const back = guestParty(await transport.join(link.code), { name: 'Ann', token: 'token-Ann' })
    await settle()
    expect(back.getState()).toMatchObject({ status: 'removed', removedFrom: 'lobby' })
    expect(after.getState().players.map((p) => p.name)).toEqual(['Max'])
  })

  it('is forgotten once its room is lost, and the app hears it', async () => {
    const transport = createMemoryTransport()
    const store = createLocalPartyStore(memoryStorage())
    const { link, lose } = losable((await openLobbyRoom(transport, store)).link)
    const lobby = hostedLobby(link, store, { admin: 'Max' })
    const lost = vi.fn<() => void>()
    lobby.onLost(lost)
    lose()
    expect(lost).toHaveBeenCalledOnce()
    expect(hostsSavedLobby(store)).toBe(false)
  })

  it('opens under a fresh code when another host holds the one it had before a reload', async () => {
    const transport = createMemoryTransport()
    const store = createLocalPartyStore(memoryStorage())
    const before = await openLobbyRoom(transport, store)
    hostedLobby(before.link, store, { admin: 'Max' })
    // The relay gave the code to another host meanwhile.
    before.link.close()
    await transport.host(before.link.code)

    const { link, restore } = await openLobbyRoom(transport, store)
    expect(link.code).not.toBe(before.link.code)
    expect(restore).toBeUndefined()
  })

  it('is opened again until the admin leaves it, ending the party', async () => {
    const transport = createMemoryTransport()
    const store = createLocalPartyStore(memoryStorage())
    expect(hostsSavedLobby(store)).toBe(false)
    const { link } = await openLobbyRoom(transport, store)
    const lobby = hostedLobby(link, store, { admin: 'Max' })
    expect(hostsSavedLobby(store)).toBe(true)
    endHostedParty(lobby, store)
    expect(hostsSavedLobby(store)).toBe(false)
  })
})
