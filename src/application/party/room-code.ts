// The relay checks the codes it is asked for against the same alphabet: one source, shared with it.
import { ROOM_CODE_ALPHABET as ALPHABET, ROOM_CODE_LENGTH as LENGTH } from '../../../relay/src/wire'
import { isTransportError, type HostLink, type PartyTransport } from './transport'

/** How many codes a host draws before giving up; a clash is already rare. */
const ATTEMPTS = 5

/** Draws a room code: 6 characters from an unambiguous alphabet. */
export function drawRoomCode(random: () => number = Math.random): string {
  return Array.from({ length: LENGTH }, () => ALPHABET[Math.floor(random() * ALPHABET.length)]).join('')
}

/** The room code someone typed or an invite link carried, whatever its case, spaces or dashes; undefined if it is not one. */
export function readRoomCode(input: string): string | undefined {
  const code = input.replace(/[\s-]/g, '').toUpperCase()
  return code.length === LENGTH && [...code].every((c) => ALPHABET.includes(c)) ? code : undefined
}

interface OpenRoom {
  /** The code this host held before a reload, to take back rather than draw a new one. */
  reclaim?: string
  random?: () => number
}

/**
 * Opens a room for a host: under a freshly drawn code, drawing again while
 * the code is taken, or under the code it held before a reload.
 */
export async function openRoom(
  transport: PartyTransport,
  { reclaim, random = Math.random }: OpenRoom = {},
): Promise<HostLink> {
  if (reclaim !== undefined) return transport.host(reclaim, { reclaim: true })
  for (let attempt = 1; ; attempt++) {
    try {
      return await transport.host(drawRoomCode(random))
    } catch (error) {
      if (!isTransportError(error, 'roomTaken') || attempt === ATTEMPTS) throw error
    }
  }
}
