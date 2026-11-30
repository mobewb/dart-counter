import { defineConfig } from '@playwright/test'
import { browserDefaults, devices, emulate, type Device } from './e2e/support/devices'

// Node's `process`, typed here rather than through @types/node: Playwright is the one dev dependency the browser tests add.
declare const process: { env: { CI?: string } }

const CI = Boolean(process.env.CI)
const PORT = 4173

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
  webServer: {
    command: `npx vite build && npm run preview -- --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: !CI,
    timeout: 120_000,
  },
})
