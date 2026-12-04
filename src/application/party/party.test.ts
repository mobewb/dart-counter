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
import { hostPartyMatch } from './host'
import { hostLobby } from './lobby'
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

/** A match started from a lobby where each player joined from their own phone, with the token `token-<name>`. */
async function party(setup: MatchSetup = clock) {
  const transport = createMemoryTransport()
  const repository = memoryRepository()
  const bindings = Object.fromEntries(setup.names.map((name, player) => [`token-${name}`, player]))
  const host = hostPartyMatch(await transport.host(CODE), {
    repository,
    current: newCurrentMatch(setup, 0, 'm1'),
    bindings,
  })
  const join = async (name: string, token = `token-${name}`, history = memoryRepository()) => {
    const guest = guestParty(await transport.join(CODE), { name, token, repository: history, now: () => 7 })
    await settle()
    return guest
  }
  return { transport, repository, host, join }
}

describe('joining a party', () => {
  it('gives a guest the player their phone was bound to in the lobby, and sends them the match', async () => {
    const { host, join } = await party()
    const ann = await join('Ann')
    expect(ann.getState()).toMatchObject({
      status: 'joined',
      you: 0,
      matchId: 'm1',
      players: [
        { name: 'Ann', device: 'guest', online: true },
        { name: 'Bob', device: 'guest', online: false },
      ],
      rejection: null,
    })
    expect(ann.getState().match?.darts).toEqual([])
    expect(host.getState().players[0]).toEqual({ name: 'Ann', device: 'guest', online: true })
  })

  it('gives a guest coming back with their token the same player', async () => {
    const { host, join } = await party()
    const ann = await join('Ann')
    ann.close()
    await settle()
    expect(host.getState().players[0]).toEqual({ name: 'Ann', device: 'guest', online: false })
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

describe('starting the match from the lobby', () => {
  it("hands the lobby's guests over to the match: they follow it without joining again", async () => {
    const transport = createMemoryTransport()
    const lobby = hostLobby(await transport.host(CODE), { admin: 'Max' })
    const ann = guestParty(await transport.join(CODE), { name: 'Ann', token: 'token-Ann' })
    await settle()
    const { link, guests } = lobby.release()
    const setup = startMatch({ mode: 'clock', names: ['Max', 'Ann'], options: {} })
    const host = hostPartyMatch(link, {
      repository: memoryRepository(),
      current: newCurrentMatch(setup, 0, 'm1'),
      bindings: lobby.getState().bindings,
      guests,
    })
    await settle()
    expect(ann.getState()).toMatchObject({ status: 'joined', matchId: 'm1', you: 1 })
    expect(host.getState().players[1]).toEqual({ name: 'Ann', device: 'guest', online: true })

    // The lobby's screen goes; the match keeps the link.
    lobby.close()
    host.throwDart(s(1))
    await settle()
    expect(ann.getState()).toMatchObject({ status: 'joined' })
    expect(ann.getState().match?.darts).toEqual([s(1)])
  })

  it('locks the players: a phone that was not in the lobby watches, whatever its name', async () => {
    const { host, join } = await party()
    const late = await join('Bob', 'late-token')
    expect(late.getState()).toMatchObject({ status: 'joined', you: null, rejection: null })
    expect(host.getState().players[1]).toEqual({ name: 'Bob', device: 'guest', online: false })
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
  it("takes back a guest's own dart in their current turn", async () => {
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

describe('the players a party shows', () => {
  it("tells the admin's own player, a guest's and a player with no phone apart", async () => {
    const transport = createMemoryTransport()
    const setup = startMatch({ mode: 'clock', names: ['Max', 'Ann', 'Cid'], options: {} })
    const host = hostPartyMatch(await transport.host(CODE), {
      repository: memoryRepository(),
      current: newCurrentMatch(setup, 0, 'm1'),
      bindings: { 'token-Ann': 1 },
      admin: 'max',
    })
    const ann = guestParty(await transport.join(CODE), { name: 'Ann', token: 'token-Ann' })
    await settle()
    const players = [
      { name: 'Max', device: 'host', online: true },
      { name: 'Ann', device: 'guest', online: true },
      { name: 'Cid', device: null, online: false },
    ]
    expect(host.getState().players).toEqual(players)
    expect(ann.getState().players).toEqual(players)
  })
})

describe('removing a player mid-match', () => {
  it('keeps the player in the match, tells their phone it was removed and drops it; the admin enters their darts', async () => {
    const { host, join } = await party()
    const ann = await join('Ann')
    const bob = await join('Bob')
    host.removePlayer(0)
    await settle()
    expect(ann.getState().status).toBe('removed')
    expect(host.getState().match.setup.names).toEqual(['Ann', 'Bob'])
    expect(host.getState().players[0]).toEqual({ name: 'Ann', device: null, online: false })
    expect(host.getState().bindings).toEqual({ 'token-Bob': 1 })
    expect(bob.getState().players[0]).toEqual({ name: 'Ann', device: null, online: false })

    host.throwDart(s(1))
    await settle()
    expect(bob.getState().match?.darts).toEqual([s(1)])
  })

  it('tells the removed phone again that it was removed if it comes back', async () => {
    const { host, join } = await party()
    await join('Ann')
    host.removePlayer(0)
    await settle()
    const back = await join('Ann')
    expect(back.getState()).toMatchObject({ status: 'removed', removedFrom: 'match' })
    expect(host.getState().players[0]).toEqual({ name: 'Ann', device: null, online: false })
  })

  it('tells a phone removed while it was offline that it was removed, once back', async () => {
    const { host, join } = await party()
    const ann = await join('Ann')
    ann.close()
    await settle()
    host.removePlayer(0)
    const back = await join('Ann')
    expect(back.getState()).toMatchObject({ status: 'removed', removedFrom: 'match' })
    expect(host.getState().removed).toEqual({ 'token-Ann': 'match' })
  })

  it('keeps the removed phone out of the lobby of the rematch, its player kept with no phone', async () => {
    const { host, join } = await party()
    await join('Ann')
    host.removePlayer(0)
    const { match, bindings, removed } = host.getState()
    const lobby = hostLobby(host.toLobby().link, {
      admin: null,
      roster: { names: match.setup.names, bindings },
      removed,
    })
    const back = await join('Ann')
    expect(back.getState()).toMatchObject({ status: 'removed', removedFrom: 'match' })
    expect(lobby.getState().players[0]).toEqual({ name: 'Ann', device: null, online: false })
  })
})

describe('a phone removed in the lobby', () => {
  it('stays out of the match the lobby starts', async () => {
    const transport = createMemoryTransport()
    const lobby = hostLobby(await transport.host(CODE), { admin: 'Max' })
    const ann = guestParty(await transport.join(CODE), { name: 'Ann', token: 'token-Ann' })
    await settle()
    ann.close()
    await settle()
    lobby.removePlayer(1)
    const { link, guests, removed } = lobby.release()
    const setup = startMatch({ mode: 'clock', names: ['Max'], options: {} })
    hostPartyMatch(link, { repository: memoryRepository(), current: newCurrentMatch(setup, 0, 'm1'), guests, removed })
    const back = guestParty(await transport.join(CODE), { name: 'Ann', token: 'token-Ann' })
    await settle()
    expect(back.getState()).toMatchObject({ status: 'removed', removedFrom: 'lobby' })
  })
})

describe('a rematch through the lobby', () => {
  it('takes every phone back to the lobby with the same players, where spectators and new guests join', async () => {
    const { host, join } = await party()
    const ann = await join('Ann')
    const zoe = await join('Zoe')
    host.throwDart(s(1))
    await settle()

    const { link, guests } = host.toLobby()
    const lobby = hostLobby(link, {
      admin: null,
      roster: { names: host.getState().match.setup.names, bindings: host.getState().bindings },
      guests,
    })
    await settle()
    expect(ann.getState()).toMatchObject({ status: 'joined', match: null, you: 0 })
    expect(zoe.getState()).toMatchObject({ status: 'joined', match: null, you: 2 })
    const cid = await join('Cid')
    expect(cid.getState()).toMatchObject({ status: 'joined', you: 3 })
    expect(lobby.getState().players).toEqual([
      { name: 'Ann', device: 'guest', online: true },
      { name: 'Bob', device: 'guest', online: false },
      { name: 'Zoe', device: 'guest', online: true },
      { name: 'Cid', device: 'guest', online: true },
    ])

    // The match no longer answers: a dart from the lobby is turned down.
    ann.throwDart(s(1))
    await settle()
    expect(host.getState().match.darts).toEqual([s(1)])
  })

  it('seats the admin again when they played', async () => {
    const transport = createMemoryTransport()
    const setup = startMatch({ mode: 'clock', names: ['Max', 'Ann'], options: {} })
    const host = hostPartyMatch(await transport.host(CODE), {
      repository: memoryRepository(),
      current: newCurrentMatch(setup, 0, 'm1'),
    })
    const lobby = hostLobby(host.toLobby().link, { admin: 'Max', roster: { names: setup.names, bindings: {} } })
    expect(lobby.getState().players).toEqual([
      { name: 'Max', device: 'host', online: true },
      { name: 'Ann', device: null, online: false },
    ])
  })
})

describe("a guest's history", () => {
  const solo = startMatch({ mode: 'clock', names: ['Ann'], options: {} })
  const finish = (host: { throwDart(dart: Dart): void }) => {
    for (let segment = 1; segment <= 20; segment++) host.throwDart(s(segment))
    host.throwDart({ segment: 25, multiplier: 1 })
  }

  it("gets the finished match, under the host's match id, with its winner and results", async () => {
    const { host, join } = await party(solo)
    const history = memoryRepository()
    await join('Ann', 'token-Ann', history)
    finish(host)
    await settle()
    const saved = await history.listFinished()
    expect(saved).toHaveLength(1)
    expect(saved[0]).toMatchObject({ id: 'm1', setup: solo, winner: 0, finishedAt: 7 })
    expect(saved[0]?.darts).toHaveLength(21)
    expect(saved[0]?.results).toEqual(host.getState().match.results)
    expect(await history.loadCurrent()).toBeUndefined()
  })

  it('keeps a single entry when the final snapshot comes again, e.g. after a reconnect', async () => {
    const { host, join } = await party(solo)
    const history = memoryRepository()
    const ann = await join('Ann', 'token-Ann', history)
    finish(host)
    await settle()
    ann.close()
    await join('Ann', 'token-Ann', history)
    expect(await history.listFinished()).toHaveLength(1)
  })

  it('drops the match again when the host undoes the winning dart', async () => {
    const { host, join } = await party(solo)
    const history = memoryRepository()
    await join('Ann', 'token-Ann', history)
    finish(host)
    await settle()
    host.undo()
    await settle()
    expect(await history.listFinished()).toEqual([])
  })

  it("leaves a spectator's history unchanged", async () => {
    const { host, join } = await party(solo)
    const history = memoryRepository()
    await join('Zoe', 'token-Zoe', history)
    finish(host)
    await settle()
    expect(await history.listFinished()).toEqual([])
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
    expect(host.getState().players[0]?.online).toBe(false)
  })

  it('tells a guest whose host is on another version that the app is outdated', async () => {
    const transport = createMemoryTransport()
    const host = await transport.host(CODE)
    host.onMessage((peer) =>
      host.send(peer, { v: PROTOCOL_VERSION + 1, type: 'versionMismatch', version: PROTOCOL_VERSION + 1 }),
    )
    const guest = guestParty(await transport.join(CODE), { name: 'Ann', token: 't' })
    await settle()
    expect(guest.getState().status).toBe('outdated')
  })
})

describe('leaving', () => {
  it('tells every guest, player or spectator, that the admin ended the party, and frees the room code', async () => {
    const { transport, host, join } = await party()
    const ann = await join('Ann')
    const zoe = await join('Zoe')
    host.close()
    await settle()
    expect(ann.getState().status).toBe('ended')
    expect(zoe.getState().status).toBe('ended')
    await expect(transport.host(CODE)).resolves.toBeDefined()
  })

  it('shows a guest as disconnected when the host drops out without ending the party', async () => {
    const transport = createMemoryTransport()
    const room = await transport.host(CODE)
    const ann = guestParty(await transport.join(CODE), { name: 'Ann', token: 'token-Ann' })
    await settle()
    room.close()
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
  x01: {
    mode: 'x01',
    names: ['Ann', 'Bob', 'Cid'],
    teams: [1, 2, 1],
    options: { startScore: 101, doubleIn: false, doubleOut: true, legsToWinSet: 2, setsToWinMatch: 1 },
  },
  cricket: { mode: 'cricket', names: ['Ann', 'Bob', 'Cid'], teams: [1, 2, 1], options: {} },
  crazy: { mode: 'crazy', names: ['Ann', 'Bob', 'Cid'], teams: [1, 2, 1], options: {} },
  clock: { mode: 'clock', names: ['Ann', 'Bob', 'Cid'], teams: [1, 2, 1], options: {} },
  killer: { mode: 'killer', names: ['Ann', 'Bob', 'Cid'], options: { lives: 3 } },
  three21: { mode: 'three21', names: ['Ann', 'Bob', 'Cid'], options: {}, maxRounds: 4 },
}

/** A spread of darts that moves every mode along: scores, marks, busts, kills. */
const darts: Dart[] = [20, 19, 25, 1, 2, 3, 18, 17, 0, 20, 5, 15, 16, 25, 4, 6, 1, 20, 14, 13, 12, 11, 10, 9].map(
  (segment, i) => ({ segment, multiplier: segment === 0 ? 1 : segment === 25 ? 2 : (((i % 3) + 1) as 1 | 2 | 3) }),
)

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
    const startHostedMatch = host.getState().match
    const guestMatch = spectator.getState().match!
    expect(startHostedMatch.darts.length).toBeGreaterThan(3)
    expect(guestMatch.state).toEqual(startHostedMatch.state)
    expect(guestMatch.thrower).toBe(startHostedMatch.thrower)
    expect(guestMatch.results).toEqual(startHostedMatch.results)
    expect(guestMatch).toEqual(openMatch(setup, startHostedMatch.darts))
  })
})
