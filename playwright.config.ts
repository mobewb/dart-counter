import { defineConfig } from '@playwright/test'
import { browserDefaults, devices, emulate, type Device } from './e2e/support/devices'

// Node's `process`, typed here rather than through @types/node: Playwright is the one dev dependency the browser tests add.
declare const process: { env: { CI?: string } }

const CI = Boolean(process.env.CI)
const PORT = 4173
/** The relay Worker, run locally for the one smoke test over the real network (e2e/party/relay.spec.ts). */
const RELAY_PORT = 8788

/**
 * Browser tests against the production preview build, one project per
 * device of the matrix. Run with `npm run test:e2e`.
 */
export default defineConfig<{ device: Device }>({
  testDir: 'e2e',
  outputDir: 'test-results',
  fullyParallel: true,
  forbidOnly: CI,
  retries: CI ? 1 : 0,
  reporter: CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://localhost:${PORT}`,
    browserName: 'chromium',
    ...browserDefaults,
    trace: 'retain-on-failure',
  },
  projects: devices.map((device) => ({
    name: device.name,
    use: { device, ...emulate(device) },
  })),
  webServer: [
    {
      // Built to reach the local relay below; the other party specs swap in their fake transport.
      command: `VITE_RELAY_URL=ws://localhost:${RELAY_PORT} npx vite build && npm run preview -- --port ${PORT} --strictPort`,
      url: `http://localhost:${PORT}`,
      reuseExistingServer: !CI,
      timeout: 120_000,
    },
    {
      // The relay answers 404 at its root, so Playwright waits for the port instead of a URL.
      command: `npm run relay:dev -- --port ${RELAY_PORT} --ip localhost`,
      port: RELAY_PORT,
      env: { WRANGLER_SEND_METRICS: 'false' },
      reuseExistingServer: !CI,
      timeout: 60_000,
    },
  ],
})
