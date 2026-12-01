import { describe, expect, it } from 'vitest'
import type { Dart } from '../../domain'
// The in-memory transport is the port's test double, as fake-indexeddb is the repository's.
import { createMemoryTransport } from '../../infrastructure/party/memory-transport'
import { openMatch } from '../match'
import type { CurrentMatch, FinishedMatch, MatchRepository } from '../match-repository'
import { newCurrentMatch } from '../match-persistence'
import { startMatch, type MatchRequest } from '../match-setup'
import { gameModes, type GameModeId, type MatchSetup } from '../modes'
import { guestParty } from './guest'
import { hostParty } from './host'
import { PROTOCOL_VERSION } from './protocol'

function memoryRepository(): MatchRepository & { current(): CurrentMatch | undefined } {
  let current: CurrentMatch | undefined
  const history = new Map<string, FinishedMatch>()
  return {
    current: () => current,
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

async function party(setup: MatchSetup = clock) {
  const transport = createMemoryTransport()
  const repository = memoryRepository()
  const host = hostParty(await transport.host(CODE), { repository, current: newCurrentMatch(setup, 0, 'm1') })
  const join = async (name: string, token = `token-${name}`) => {
    const guest = guestParty(await transport.join(CODE), { name, token })
    await settle()
    return guest
  }
  return { transport, repository, host, join }
}

describe('joining a party', () => {
  it('binds a guest to the player of the same name, and sends them the match', async () => {
    const { host, join } = await party()
    const ann = await join('ann')
    expect(ann.getState()).toMatchObject({
      status: 'joined',
      you: 0,
      matchId: 'm1',
      players: [{ name: 'Ann', guest: true, online: true }, { name: 'Bob', guest: false, online: false }],
      rejection: null,
    })
    expect(ann.getState().match?.darts).toEqual([])
    expect(host.getState().players[0]).toEqual({ name: 'Ann', guest: true, online: true })
  })

  it('turns down a name another guest holds', async () => {
    const { join } = await party()
    await join('Ann')
    const impostor = await join('Ann', 'other-token')
    expect(impostor.getState()).toMatchObject({ status: 'joining', rejection: 'nameTaken' })
  })

  it('gives a guest coming back with their token the same player', async () => {
    const { host, join } = await party()
    const ann = await join('Ann')
    ann.close()
    await settle()
    expect(host.getState().players[0]).toEqual({ name: 'Ann', guest: true, online: false })
    const back = await join('whatever', 'token-Ann')
    expect(back.getState().you).toBe(0)
    expect(host.getState().players[0]?.online).toBe(true)
  })

  it('lets a guest who is not a player watch, read-only', async () => {
    const { join } = await party()
    const zoe = await join('Zoe')
    expect(zoe.getState()).toMatchObject({ status: 'joined', you: null })
    zoe.throwDart(s(1))
    await settle()
    expect(zoe.getState()).toMatchObject({ rejection: 'notYourTurn' })
    expect(zoe.getState().match?.darts).toEqual([])
  })

  it('tells every guest who is online', async () => {
    const { join } = await party()
    const ann = await join('Ann')
    const bob = await join('Bob')
    expect(ann.getState().players.map((p) => p.online)).toEqual([true, true])
    bob.close()
    await settle()
    expect(ann.getState().players.map((p) => p.online)).toEqual([true, false])
  })
})

describe('darts sent by guests', () => {
  it('applies a dart from the side whose turn it is, and sends every guest the new log', async () => {
    const { host, repository, join } = await party()
    const ann = await join('Ann')
    const bob = await join('Bob')
    ann.throwDart(s(1))
    await settle()
    expect(host.getState().match.darts).toEqual([s(1)])
    expect(ann.getState().match?.darts).toEqual([s(1)])
    expect(bob.getState().match?.darts).toEqual([s(1)])
    expect(repository.current()?.darts).toEqual([s(1)])
  })

  it('turns down a dart from another side, and keeps the log', async () => {
    const { host, join } = await party()
    const ann = await join('Ann')
    const bob = await join('Bob')
    bob.throwDart(s(1))
    await settle()
    expect(bob.getState().rejection).toBe('notYourTurn')
    expect(host.getState().match.darts).toEqual([])
    expect(ann.getState().match?.darts).toEqual([])
  })

  it('turns down intents from a device that has not joined', async () => {
    const { transport, host } = await party()
    const link = await transport.join(CODE)
    const replies: unknown[] = []
    link.onMessage((m) => replies.push(m))
    link.send({ v: PROTOCOL_VERSION, type: 'throw', dart: s(1) })
    await settle()
    expect(replies).toEqual([{ v: PROTOCOL_VERSION, type: 'rejected', reason: 'notJoined' }])
    expect(host.getState().match.darts).toEqual([])
  })
})

describe('undo sent by guests', () => {
  it('takes back a guest\'s own dart in their current turn', async () => {
    const { host, join } = await party()
    const ann = await join('Ann')
    ann.throwDart(s(1))
    ann.throwDart(s(2))
    await settle()
    ann.undo()
    await settle()
    expect(host.getState().match.darts).toEqual([s(1)])
    expect(ann.getState().match?.darts).toEqual([s(1)])
  })

  it('turns down an undo across turns', async () => {
    const { host, join } = await party()
    const ann = await join('Ann')
    const bob = await join('Bob')
    ;[s(1), s(2), s(3)].forEach((dart) => ann.throwDart(dart))
    await settle()
    bob.throwDart(s(1))
    await settle()
    ann.undo()
    await settle()
    expect(ann.getState().rejection).toBe('cannotUndo')
    expect(host.getState().match.darts).toHaveLength(4)
  })
})

describe('the admin on the host', () => {
  it('enters darts for any side and undoes across turns, and every guest follows', async () => {
    const { host, join } = await party()
    const bob = await join('Bob')
    ;[s(1), s(2), s(3), s(1)].forEach((dart) => host.throwDart(dart))
    host.undo()
    host.undo()
    await settle()
    expect(host.getState().match.darts).toEqual([s(1), s(2)])
    expect(bob.getState().match?.darts).toEqual([s(1), s(2)])
  })
})

describe('protocol versions', () => {
  it('answers a message on another protocol version with a version mismatch', async () => {
    const { transport, host } = await party()
    const link = await transport.join(CODE)
    const replies: unknown[] = []
    link.onMessage((m) => replies.push(m))
    link.send({ v: PROTOCOL_VERSION + 1, type: 'join', name: 'Ann', token: 't' })
    await settle()
    expect(replies).toEqual([{ v: PROTOCOL_VERSION, type: 'versionMismatch', version: PROTOCOL_VERSION }])
    expect(host.getState().players[0]?.guest).toBe(false)
  })

  it('tells a guest whose host is on another version that the app is outdated', async () => {
    const transport = createMemoryTransport()
    const host = await transport.host(CODE)
    host.onMessage((peer) => host.send(peer, { v: PROTOCOL_VERSION + 1, type: 'versionMismatch', version: PROTOCOL_VERSION + 1 }))
    const guest = guestParty(await transport.join(CODE), { name: 'Ann', token: 't' })
    await settle()
    expect(guest.getState().status).toBe('outdated')
  })
})

describe('leaving', () => {
  it('shows a guest as disconnected once the host ends the party', async () => {
    const { host, join } = await party()
    const ann = await join('Ann')
    host.close()
    await settle()
    expect(ann.getState().status).toBe('disconnected')
  })

  it('tells subscribers of each change', async () => {
    const { host, join } = await party()
    const ann = await join('Ann')
    let hostChanges = 0
    let guestChanges = 0
    host.subscribe(() => hostChanges++)
    ann.subscribe(() => guestChanges++)
    ann.throwDart(s(1))
    await settle()
    expect(hostChanges).toBeGreaterThan(0)
    expect(guestChanges).toBeGreaterThan(0)
  })
})

const requests: { [K in GameModeId]: MatchRequest & { mode: K } } = {
  x01: { mode: 'x01', names: ['Ann', 'Bob', 'Cid'], teams: [1, 2, 1], options: { startScore: 101, doubleIn: false, doubleOut: true, legsToWinSet: 2, setsToWinMatch: 1 } },
  cricket: { mode: 'cricket', names: ['Ann', 'Bob', 'Cid'], teams: [1, 2, 1], options: {} },
  crazy: { mode: 'crazy', names: ['Ann', 'Bob', 'Cid'], teams: [1, 2, 1], options: {} },
  clock: { mode: 'clock', names: ['Ann', 'Bob', 'Cid'], teams: [1, 2, 1], options: {} },
  killer: { mode: 'killer', names: ['Ann', 'Bob', 'Cid'], options: { lives: 3 } },
  three21: { mode: 'three21', names: ['Ann', 'Bob', 'Cid'], options: {}, maxRounds: 4 },
}

/** A spread of darts that moves every mode along: scores, marks, busts, kills. */
const darts: Dart[] = [20, 19, 25, 1, 2, 3, 18, 17, 0, 20, 5, 15, 16, 25, 4, 6, 1, 20, 14, 13, 12, 11, 10, 9].map((segment, i) =>
  ({ segment, multiplier: segment === 0 ? 1 : segment === 25 ? 2 : ((i % 3) + 1) as 1 | 2 | 3 }))

describe.each(gameModes)('a guest replaying a %s snapshot', (mode) => {
  it('shows the same match as the host', async () => {
    const setup = startMatch(requests[mode], () => 0.3)
    const { host, join } = await party(setup)
    const spectator = await join('Zoe')
    for (const dart of darts) {
      if (host.getState().match.state.status === 'finished') break
      host.throwDart(dart)
    }
    await settle()
    const hostMatch = host.getState().match
    const guestMatch = spectator.getState().match!
    expect(hostMatch.darts.length).toBeGreaterThan(3)
    expect(guestMatch.state).toEqual(hostMatch.state)
    expect(guestMatch.thrower).toBe(hostMatch.thrower)
    expect(guestMatch.results).toEqual(hostMatch.results)
    expect(guestMatch).toEqual(openMatch(setup, hostMatch.darts))
  })
})
