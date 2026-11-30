import { test as base } from '@playwright/test'
import { phonePortrait, type Device } from './devices'

/** Playwright's test API, plus the device under test. Every spec imports `test` from here. */
export const test = base.extend<{ device: Device }>({
  // Set per project in playwright.config.ts.
  device: [phonePortrait, { option: true }],
})

export { expect } from '@playwright/test'
