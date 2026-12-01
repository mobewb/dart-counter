import { describe, expect, it, vi } from 'vitest'
import type { Dart } from '../../domain'
// The in-memory transport is the port's test double, as fake-indexeddb is the repository's.
import { createMemoryTransport } from '../../infrastructure/party/memory-transport'
import type { CurrentMatch, FinishedMatch, MatchRepository } from '../match-repository'
import { newCurrentMatch } from '../match-persistence'
import { startMatch } from '../match-setup'
import { guestParty } from './guest'
import { hostPartyMatch } from './host'
import { openRoom } from './room-code'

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

/** Lets every message in flight arrive, and every save land. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

const s = (segment: number): Dart => ({ segment, multiplier: 1 })
const CODE = 'ABC234'
const clock = startMatch({ mode: 'clock', names: ['Ann', 'Bob'], options: {} })
const bindings = { 'token-Ann': 0, 'token-Bob': 1 }

/** A party whose guest Ann keeps trying to get back to the host when it goes away. */
async function party() {
  const transport = createMemoryTransport()
  const repository = memoryRepository()
  const started = newCurrentMatch(clock, 0, 'm1')
  await repository.saveCurrent(started)
  const link = await transport.host(CODE)
  const host = hostPartyMatch(link, { repository, current: started, bindings })
  const ann = guestParty(await transport.join(CODE), {
    name: 'Ann',
    token: 'token-Ann',
    reconnect: () => transport.join(CODE),
    retryEvery: 5,
  })
  await settle()
  /** The host's app comes back after a reload: the saved match, under the same room code. */
  const reload = async () => {
    const current = await repository.loadCurrent()
    return hostPartyMatch(await openRoom(transport, { reclaim: CODE }), { repository, current: current!, bindings })
  }
  /** The host's page goes (a reload, a crash): its connections drop, with no word to the guests. */
  const goAway = () => link.close()
  return { host, ann, goAway, reload }
}

describe('when the host goes away', () => {
  it('a guest waits for the host, then is back as the same player, with the same score, once it returns', async () => {
    const { host, ann, goAway, reload } = await party()
    host.throwDart(s(1))
    await settle()
    goAway()
    await settle()
    expect(ann.getState()).toMatchObject({ status: 'waitingForHost', you: 0 })
    expect(ann.getState().match?.darts).toEqual([s(1)])

    const back = await reload()
    await vi.waitFor(() => expect(ann.getState()).toMatchObject({ status: 'joined', you: 0 }))
    expect(ann.getState().match?.darts).toEqual([s(1)])
    expect(back.getState().players[0]).toEqual({ name: 'Ann', device: 'guest', online: true })
  })

  it('a guest that leaves while waiting stops trying to get back', async () => {
    const { ann, goAway, reload } = await party()
    goAway()
    await settle()
    ann.close()
    const back = await reload()
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(back.getState().players[0]?.online).toBe(false)
  })

  it('a guest keeps trying while the host is still away', async () => {
    const { ann, goAway, reload } = await party()
    goAway()
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(ann.getState().status).toBe('waitingForHost')
    await reload()
    await vi.waitFor(() => expect(ann.getState().status).toBe('joined'))
  })

  it('a guest whose host ended the party does not wait for it', async () => {
    const { host, ann } = await party()
    host.close()
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(ann.getState().status).toBe('ended')
  })
})
