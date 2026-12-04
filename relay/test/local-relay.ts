import { createTestHarness } from 'wrangler'

/** Limits small enough for tests to reach them quickly. */
export const TEST_LIMITS = { GRACE_MS: 400, MAX_GUESTS: 3, MAX_MESSAGE_BYTES: 1024, STALE_MS: 1_000 }

/**
 * How often test phones ping the relay. A phone takes the relay for gone
 * after three silent pings, and the relay a phone after STALE_MS: both
 * leave room for a busy CI runner that stalls for a few hundred ms.
 */
export const TEST_KEEPALIVE_MS = 200

/**
 * Runs the relay Worker locally (workerd, through wrangler's test harness),
 * with the test limits. Resolves with its WebSocket base URL and a stop.
 */
export async function startLocalRelay(): Promise<{ url: string; stop: () => Promise<void> }> {
  const server = createTestHarness({
    root: new URL('..', import.meta.url).pathname,
    workers: [{ configPath: './wrangler.jsonc', vars: TEST_LIMITS }],
  })
  const { url } = await server.listen()
  return { url: url.href.replace(/^http/, 'ws').replace(/\/$/, ''), stop: () => server.close() }
}
