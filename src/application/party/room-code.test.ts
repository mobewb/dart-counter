import { describe, expect, it } from 'vitest'
// The in-memory transport is the port's test double, as fake-indexeddb is the repository's.
import { createMemoryTransport } from '../../infrastructure/party/memory-transport'
import { drawRoomCode, openRoom, readRoomCode } from './room-code'
import { isTransportError } from './transport'

/** A random source returning the given values in turn. */
const sequence =
  (...values: number[]) =>
  () =>
    values.shift() ?? 0

describe('readRoomCode', () => {
  it('reads a typed code in any case, ignoring spaces and dashes', () => {
    expect(readRoomCode(' abc-23 4 ')).toBe('ABC234')
  })

  it('reads nothing from a code of the wrong length or with a misreadable character', () => {
    expect(readRoomCode('ABC23')).toBeUndefined()
    expect(readRoomCode('ABC2345')).toBeUndefined()
    expect(readRoomCode('ABC1O4')).toBeUndefined()
  })
})

describe('drawRoomCode', () => {
  it('draws 6 characters from an alphabet without 0, O, 1, I or L', () => {
    expect(drawRoomCode(sequence(0, 0, 0, 0, 0, 0))).toBe('AAAAAA')
    expect(drawRoomCode(() => 0.9999)).toBe('999999')
    const codes = Array.from({ length: 200 }, () => drawRoomCode())
    for (const code of codes) expect(code).toMatch(/^[A-HJKMNP-Z2-9]{6}$/)
  })
})

describe('openRoom', () => {
  it('draws a new code when the drawn one is taken', async () => {
    const transport = createMemoryTransport()
    await transport.host('AAAAAA')
    const link = await openRoom(transport, {
      random: sequence(0, 0, 0, 0, 0, 0, 0.9999, 0.9999, 0.9999, 0.9999, 0.9999, 0.9999),
    })
    expect(link.code).toBe('999999')
  })

  it('reclaims the given code after a reload instead of drawing one', async () => {
    const transport = createMemoryTransport()
    const link = await openRoom(transport, { reclaim: 'ABC234' })
    expect(link.code).toBe('ABC234')
  })

  it('gives up when the code to reclaim stays taken', async () => {
    const transport = createMemoryTransport()
    await transport.host('ABC234')
    await expect(openRoom(transport, { reclaim: 'ABC234' })).rejects.toSatisfy((e) => isTransportError(e, 'roomTaken'))
  })

  it('reports an unreachable network instead of drawing more codes', async () => {
    const transport = createMemoryTransport()
    let tries = 0
    const offline = { ...transport, host: async () => (tries++, Promise.reject(new Error('offline'))) }
    await expect(openRoom(offline)).rejects.toThrow('offline')
    expect(tries).toBe(1)
  })
})
