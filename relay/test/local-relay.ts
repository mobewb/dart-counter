import { createTestHarness } from 'wrangler'

/** Limits small enough for tests to reach them quickly. */
export const TEST_LIMITS = { GRACE_MS: 400, MAX_GUESTS: 3, MAX_MESSAGE_BYTES: 1024, STALE_MS: 300 }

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
