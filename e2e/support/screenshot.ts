import type { Page, TestInfo } from '@playwright/test'

/**
 * Saves a full-page screenshot for human review, as an artifact of the test
 * (under `test-results/`, uploaded by CI). Never compared with a baseline:
 * font rendering differs between macOS and the Linux CI runner.
 */
export async function saveScreenshot(page: Page, testInfo: TestInfo, name: string) {
  const path = testInfo.outputPath(`${name}.png`)
  await page.screenshot({ path, fullPage: true })
  await testInfo.attach(name, { path, contentType: 'image/png' })
}
