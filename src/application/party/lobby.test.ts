import { describe, expect, it, vi } from 'vitest'
// The in-memory transport is the port's test double, as fake-indexeddb is the repository's.
import { createMemoryTransport } from '../../infrastructure/party/memory-transport'
import { guestParty } from './guest'
import { hostLobby } from './lobby'

/** Lets every message in flight arrive. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

const CODE = 'ABC234'

async function lobby(admin: string | null = 'Max') {
  const transport = createMemoryTransport()
  const host = hostLobby(await transport.host(CODE), { admin })
  const join = async (name: string, token = `token-${name}`) => {
    const guest = guestParty(await transport.join(CODE), { name, token })
    await settle()
    return guest
  }
  const names = () => host.getState().players.map((p) => p.name)
  return { host, join, names }
}

describe('the host lobby', () => {
  it('starts with the admin as the only player, or nobody if the admin is not playing', async () => {
    expect((await lobby('Max')).host.getState()).toMatchObject({
      code: CODE,
      players: [{ name: 'Max', device: 'host', online: true }],
    })
    expect((await lobby(null)).host.getState().players).toEqual([])
  })

  it('adds each joining guest as a player, and every guest sees the list live', async () => {
    const { host, join, names } = await lobby()
    const ann = await join('Ann')
    const bob = await join('Bob')
    expect(names()).toEqual(['Max', 'Ann', 'Bob'])
    expect(host.getState().players[1]).toEqual({ name: 'Ann', device: 'guest', online: true })
    expect(ann.getState()).toMatchObject({ status: 'joined', match: null, you: 1 })
    expect(ann.getState().players.map((p) => p.name)).toEqual(['Max', 'Ann', 'Bob'])
    expect(bob.getState().you).toBe(2)
  })

  it('refuses a name already in the party, whatever its case', async () => {
    const { join, names } = await lobby()
    await join('Ann')
    const impostor = await join('ann ', 'other-token')
    const admin = await join('MAX', 'third-token')
    expect(impostor.getState()).toMatchObject({ status: 'joining', rejection: 'nameTaken' })
    expect(admin.getState().rejection).toBe('nameTaken')
    expect(names()).toEqual(['Max', 'Ann'])
    impostor.join('Annie')
    await settle()
    expect(impostor.getState()).toMatchObject({ status: 'joined', you: 2 })
  })

  it('turns a guest away once the party has 8 players, the most a match takes', async () => {
    const { host, join, names } = await lobby()
    ;['Bea', 'Cid', 'Dan', 'Eve', 'Fay', 'Gus'].forEach((name) => host.addPlayer(name))
    await join('Ann')
    const late = await join('Zoe')
    expect(late.getState()).toMatchObject({ status: 'joining', rejection: 'partyFull' })
    expect(names()).toHaveLength(8)
    expect(host.addPlayer('Hal')).toBe(false)
    // A player's own phone still gets in.
    expect((await join('Ann')).getState()).toMatchObject({ status: 'joined', you: 7 })
  })

  it('takes a guest whose player token happens to read "host" for a guest, not the admin', async () => {
    const { host, join, names } = await lobby()
    const odd = await join('Ann', 'host')
    expect(names()).toEqual(['Max', 'Ann'])
    expect(odd.getState().you).toBe(1)
    expect(host.getState().bindings).toEqual({ host: 1 })
  })

  it('lets the admin add players with no device', async () => {
    const { host, names } = await lobby()
    expect(host.addPlayer('Cid')).toBe(true)
    expect(host.addPlayer('cid')).toBe(false)
    expect(names()).toEqual(['Max', 'Cid'])
    expect(host.getState().players[1]).toEqual({ name: 'Cid', device: null, online: false })
  })

  it('refuses a guest the name of a player with no device: only the admin links a phone to them', async () => {
    const { host, join } = await lobby()
    host.addPlayer('Cid')
    const cid = await join('cid')
    expect(cid.getState()).toMatchObject({ status: 'joining', rejection: 'nameTaken' })
    expect(host.getState().players).toEqual([
      { name: 'Max', device: 'host', online: true },
      { name: 'Cid', device: null, online: false },
    ])
  })

  it('lets the admin link a guest to a player with no device', async () => {
    const { host, join } = await lobby()
    host.addPlayer('Cid')
    const guest = await join('Cidou')
    host.linkGuest(2, 1)
    await settle()
    expect(host.getState().players).toEqual([
      { name: 'Max', device: 'host', online: true },
      { name: 'Cid', device: 'guest', online: true },
    ])
    expect(guest.getState().you).toBe(1)
    expect(host.getState().bindings).toEqual({ 'token-Cidou': 1 })
  })

  it('lets the admin remove a player: their phone is told it was removed, and dropped', async () => {
    const { host, join, names } = await lobby()
    host.addPlayer('Cid')
    const ann = await join('Ann')
    const bob = await join('Bob')
    host.removePlayer(1)
    host.removePlayer(1)
    await settle()
    expect(names()).toEqual(['Max', 'Bob'])
    expect(ann.getState().status).toBe('removed')
    expect(bob.getState()).toMatchObject({ you: 1 })
    expect(host.getState().bindings).toEqual({ 'token-Bob': 1 })
  })

  it('keeps out a guest removed while their phone was offline: back, it is told it was removed', async () => {
    const { host, join, names } = await lobby()
    const ann = await join('Ann')
    ann.close()
    await settle()
    host.removePlayer(1)
    const back = await join('Ann')
    expect(back.getState()).toMatchObject({ status: 'removed', removedFrom: 'lobby' })
    expect(names()).toEqual(['Max'])
    // Under another name too: the phone stays out for the life of the party.
    const renamed = await join('Annie', 'token-Ann')
    expect(renamed.getState().status).toBe('removed')
    expect(names()).toEqual(['Max'])
  })

  it('lets the admin reorder the players', async () => {
    const { host, join, names } = await lobby()
    const ann = await join('Ann')
    host.movePlayer(1, 0)
    await settle()
    expect(names()).toEqual(['Ann', 'Max'])
    expect(ann.getState().you).toBe(0)
  })

  it('takes the admin out of the players, and back in, with the "I\'m playing" toggle', async () => {
    const { host, join, names } = await lobby()
    await join('Ann')
    host.setAdmin(null)
    expect(names()).toEqual(['Ann'])
    expect(host.setAdmin('ann')).toBe('nameTaken')
    expect(host.setAdmin('Max')).toBeNull()
    expect(names()).toEqual(['Max', 'Ann'])
    expect(host.setAdmin('Maxime')).toBeNull()
    expect(names()).toEqual(['Maxime', 'Ann'])
  })

  it('keeps the admin out once the party has 8 players, the most a match takes', async () => {
    const { host, names } = await lobby(null)
    ;['Ann', 'Bea', 'Cid', 'Dan', 'Eve', 'Fay', 'Gus', 'Hal'].forEach((name) => host.addPlayer(name))
    expect(host.setAdmin('Max')).toBe('partyFull')
    expect(names()).toHaveLength(8)
    expect(names()).not.toContain('Max')
  })

  it('shows a guest offline when their phone leaves, and gives the player back when it returns', async () => {
    const { host, join } = await lobby()
    const ann = await join('Ann')
    ann.close()
    await settle()
    expect(host.getState().players[1]).toEqual({ name: 'Ann', device: 'guest', online: false })
    const back = await join('Ann')
    expect(back.getState().you).toBe(1)
    expect(host.getState().players).toHaveLength(2)
  })

  it('tells every guest when the admin ends the party from the lobby', async () => {
    const { host, join } = await lobby()
    const ann = await join('Ann')
    host.close()
    await settle()
    expect(ann.getState().status).toBe('ended')
  })

  it('stops answering once released, e.g. when the match starts', async () => {
    const { host, join, names } = await lobby()
    host.release()
    const late = await join('Ann')
    expect(late.getState().status).toBe('joining')
    expect(names()).toEqual(['Max'])
  })
})

describe('the host lobby after the host reloads', () => {
  it('comes back with the same players, and a guest gets their player back with their token', async () => {
    const transport = createMemoryTransport()
    const gone = await transport.host(CODE)
    const before = hostLobby(gone, { admin: 'Max' })
    const ann = guestParty(await transport.join(CODE), {
      name: 'Ann',
      token: 'token-Ann',
      reconnect: () => transport.join(CODE),
      retryEvery: 5,
    })
    await settle()
    before.addPlayer('Cid')
    const saved = before.getState()
    // The host's page goes: its connections drop, with no word to the guests.
    gone.close()
    await settle()

    const after = hostLobby(await transport.host(CODE, { reclaim: true }), { admin: 'Someone else', restore: saved })
    expect(after.getState()).toMatchObject({
      code: CODE,
      players: [
        { name: 'Max', device: 'host', online: true },
        { name: 'Ann', device: 'guest', online: false },
        { name: 'Cid', device: null, online: false },
      ],
      bindings: { 'token-Ann': 1 },
    })
    await vi.waitFor(() => expect(ann.getState()).toMatchObject({ status: 'joined', you: 1 }))
    expect(after.getState().players[1]?.online).toBe(true)
  })
})
