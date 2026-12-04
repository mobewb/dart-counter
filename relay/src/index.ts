import { DurableObject } from 'cloudflare:workers'
import { CLOSE, PING, PONG, ROOM_CODE, type ToGuest, type ToHost } from './wire'

/*
 * The party relay. One Durable Object per room code holds the room's host
 * connection and its guests' connections, and forwards frames between them
 * without reading the party's messages. See wire.ts for the format.
 */

/** The vars are numbers in wrangler.jsonc (and in the tests' overrides), and reach the Worker as numbers. */
export interface Env {
  ROOMS: DurableObjectNamespace<Room>
  /** How long, in ms, a room waits for its dropped host to come back with the room secret. */
  GRACE_MS: number
  /** The most guests connected to one room at once. */
  MAX_GUESTS: number
  /** The largest frame, in bytes, the relay forwards. */
  MAX_MESSAGE_BYTES: number
  /** How long, in ms, a connection may stay silent (no ping) before the room takes it for gone. */
  STALE_MS: number
}

/**
 * What the relay keeps on each connection, across hibernation: `since`, when
 * it connected; `closedByRoom` marks one the room closed itself, whose close
 * is then no news to anyone.
 */
type Attachment = { since: number; closedByRoom?: true } & (
  | { role: 'host'; id: string }
  | { role: 'guest'; peer: string }
)

const ROUTE = /^\/rooms\/([^/]+)\/(host|guest)$/

export default {
  async fetch(request, env) {
    const route = ROUTE.exec(new URL(request.url).pathname)
    if (!route) return new Response('Not found', { status: 404 })
    if (request.headers.get('Upgrade') !== 'websocket') return new Response('Expected a WebSocket', { status: 426 })
    const code = route[1]!
    if (!ROOM_CODE.test(code)) return new Response('Not a room code', { status: 400 })
    return env.ROOMS.get(env.ROOMS.idFromName(code)).fetch(request)
  },
} satisfies ExportedHandler<Env>

export class Room extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env)
    // Answered without waking the room: pings cost nothing while the room hibernates.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(PING, PONG))
  }

  override async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url)
    const [client, server] = Object.values(new WebSocketPair()) as [WebSocket, WebSocket]
    if (url.pathname.endsWith('/host')) await this.openHost(server, url.searchParams.get('secret'))
    else await this.joinGuest(server)
    return new Response(null, { status: 101, webSocket: client })
  }

  /** Opens the room for a host: a free code, or a held one taken back with its secret, `presentedSecret`. */
  private async openHost(socket: WebSocket, presentedSecret: string | null) {
    /** The secret of the room's last host, if it is held or was. */
    const heldSecret = await this.ctx.storage.get<string>('secret')
    const live = await this.host()
    const goneAt = await this.ctx.storage.get<number>('goneAt')
    const held =
      heldSecret !== undefined &&
      (live !== undefined || (goneAt !== undefined && Date.now() < goneAt + this.env.GRACE_MS))
    if (held && presentedSecret !== heldSecret) return refuse(socket, 'roomTaken')
    if (live) close(live, 'replaced')
    // The guests of a host it replaces come back to the new one, which then hears them connect.
    this.guests().forEach((guest) => close(guest, 'hostGone'))

    const id = crypto.randomUUID()
    // A room taken back keeps its secret: if the host never hears `opened`, as on a network that drops it,
    // the secret it holds still takes the room back next time. Only a fresh room gets a new one.
    const secret = held ? heldSecret : crypto.randomUUID()
    await this.ctx.storage.put({ secret, host: id })
    await this.ctx.storage.delete('goneAt')
    this.ctx.acceptWebSocket(socket, ['host'])
    socket.serializeAttachment({ role: 'host', id, since: Date.now() } satisfies Attachment)
    sendTo<ToHost>(socket, { t: 'opened', secret })
    await this.schedule()
  }

  /** Lets a guest into the room, if a host is there and the room has space. */
  private async joinGuest(socket: WebSocket) {
    const host = await this.host()
    if (!host) return refuse(socket, 'unreachable')
    if (this.guests().length >= this.env.MAX_GUESTS) return refuse(socket, 'roomFull')
    const peer = crypto.randomUUID()
    this.ctx.acceptWebSocket(socket, ['guest', peer])
    socket.serializeAttachment({ role: 'guest', peer, since: Date.now() } satisfies Attachment)
    sendTo<ToGuest>(socket, { t: 'joined' })
    sendTo<ToHost>(host, { t: 'connect', peer })
  }

  /** Forwards a frame, unread past its envelope. Frames too big are refused, frames it can't read ignored. */
  override async webSocketMessage(socket: WebSocket, message: string | ArrayBuffer) {
    const size = typeof message === 'string' ? new TextEncoder().encode(message).byteLength : message.byteLength
    if (size > this.env.MAX_MESSAGE_BYTES) return sendTo<ToHost | ToGuest>(socket, { t: 'refused', reason: 'tooBig' })
    const frame = readFrame(message)
    const from = attachment(socket)
    if (from.role === 'guest') {
      const host = await this.host()
      if (host && frame?.t === 'send' && typeof frame.data === 'string')
        sendTo<ToHost>(host, { t: 'message', peer: from.peer, data: frame.data })
      return
    }
    if (from.id !== (await this.ctx.storage.get('host'))) return
    if (frame?.t === 'close') return this.closeRoom(socket)
    const guest = typeof frame?.peer === 'string' ? this.guest(frame.peer) : undefined
    if (!guest) return
    if (frame?.t === 'send' && typeof frame.data === 'string')
      sendTo<ToGuest>(guest, { t: 'message', data: frame.data })
    else if (frame?.t === 'drop') close(guest, 'dropped')
  }

  override async webSocketClose(socket: WebSocket) {
    // Answers the phone's close frame: until it hears it, its socket never fires `close`.
    try {
      socket.close()
    } catch {
      // Already closed.
    }
    const from = attachment(socket)
    if (!from.closedByRoom) await this.left(from)
  }

  override async webSocketError(socket: WebSocket) {
    await this.webSocketClose(socket)
  }

  /**
   * Every few seconds while anyone is connected: connections gone silent are
   * closed, as phones asleep. Then, once the grace period is over and no host
   * took the room back, the code is free.
   */
  override async alarm() {
    await this.closeStale()
    const goneAt = await this.ctx.storage.get<number>('goneAt')
    if (goneAt !== undefined && Date.now() >= goneAt + this.env.GRACE_MS) await this.ctx.storage.deleteAll()
    await this.schedule()
  }

  /** A connection left the room: a guest's host hears of it, a host's guests are told and the room waits for it. */
  private async left(from: Attachment) {
    if (from.role === 'guest') {
      const host = await this.host()
      if (host) sendTo<ToHost>(host, { t: 'disconnect', peer: from.peer })
    } else if (from.id === (await this.ctx.storage.get('host'))) {
      await this.hostDropped()
    }
  }

  /** Closes the connections that sent no ping for longer than STALE_MS, and tells whom it concerns. */
  private async closeStale() {
    const now = Date.now()
    for (const socket of this.ctx.getWebSockets()) {
      const from = attachment(socket)
      if (from.closedByRoom) continue
      const pinged = this.ctx.getWebSocketAutoResponseTimestamp(socket)?.getTime() ?? 0
      if (now - Math.max(from.since, pinged) <= this.env.STALE_MS) continue
      close(socket, 'stale')
      await this.left(from)
    }
  }

  /** The next alarm: a check for silent connections while anyone is connected, else the end of the grace period. */
  private async schedule() {
    const connected = this.ctx.getWebSockets().some((socket) => !attachment(socket).closedByRoom)
    const goneAt = await this.ctx.storage.get<number>('goneAt')
    const next = connected
      ? Date.now() + this.env.STALE_MS / 2
      : goneAt !== undefined
        ? goneAt + this.env.GRACE_MS
        : undefined
    if (next === undefined) await this.ctx.storage.deleteAlarm()
    else await this.ctx.storage.setAlarm(next)
  }

  /** The host's connection dropped: its guests are told, and the room waits for it with its secret. */
  private async hostDropped() {
    this.guests().forEach((guest) => close(guest, 'hostGone'))
    const now = Date.now()
    await this.ctx.storage.delete('host')
    await this.ctx.storage.put('goneAt', now)
    await this.schedule()
  }

  /** The host ended the room: every guest is disconnected and the code is free. */
  private async closeRoom(host: WebSocket) {
    this.guests().forEach((guest) => close(guest, 'roomClosed'))
    close(host, 'roomClosed')
    await this.ctx.storage.deleteAll()
    await this.ctx.storage.deleteAlarm()
  }

  /** The room's current host connection, if it has one. */
  private async host(): Promise<WebSocket | undefined> {
    const id = await this.ctx.storage.get<string>('host')
    if (id === undefined) return undefined
    return this.ctx.getWebSockets('host').find((socket) => {
      const a = attachment(socket)
      return a.role === 'host' && a.id === id && !a.closedByRoom
    })
  }

  private guests(): WebSocket[] {
    return this.ctx.getWebSockets('guest').filter((socket) => !attachment(socket).closedByRoom)
  }

  private guest(peer: string): WebSocket | undefined {
    return this.ctx.getWebSockets(peer).find((socket) => !attachment(socket).closedByRoom)
  }
}

const attachment = (socket: WebSocket) => socket.deserializeAttachment() as Attachment

function sendTo<F>(socket: WebSocket, frame: F) {
  try {
    socket.send(JSON.stringify(frame))
  } catch {
    // Already closing: whatever it misses, its end hears it closed.
  }
}

/** Why the relay closes a connection: a key of CLOSE, which gives its close code. */
type Reason = keyof typeof CLOSE

/** Closes a connection the room keeps, marked so its close is no news to anyone. */
function close(socket: WebSocket, reason: Reason) {
  socket.serializeAttachment({ ...attachment(socket), closedByRoom: true })
  sendTo(socket, { t: 'closed', reason })
  try {
    socket.close(CLOSE[reason], reason)
  } catch {
    // Already closed.
  }
}

/** Accepts a connection only to close it at once, with why. */
function refuse(socket: WebSocket, reason: Reason) {
  socket.accept()
  socket.close(CLOSE[reason], reason)
}

/** A frame's envelope, if the message is one: fields checked where they are used. */
function readFrame(message: string | ArrayBuffer): Record<string, unknown> | undefined {
  if (typeof message !== 'string') return undefined
  try {
    const frame: unknown = JSON.parse(message)
    return typeof frame === 'object' && frame !== null ? (frame as Record<string, unknown>) : undefined
  } catch {
    return undefined
  }
}
