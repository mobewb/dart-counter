import { expect, type Locator, type Page } from '@playwright/test'

/**
 * Layout assertions on what a player sees: element boxes compared with the
 * viewport and with each other, never class names or computed styles.
 */

/** Rounding slack, in CSS pixels, for sub-pixel layouts. */
const SLACK = 1

export interface Box {
  x: number
  y: number
  width: number
  height: number
}

const right = (b: Box) => b.x + b.width
const bottom = (b: Box) => b.y + b.height

/** The element's box in the viewport's coordinates; it must be rendered. */
export async function boxOf(locator: Locator): Promise<Box> {
  await expect(locator).toBeVisible()
  const box = await locator.boundingBox()
  if (!box) throw new Error(`${locator} has no box`)
  return box
}

/** The page fits in the viewport: it doesn't scroll, either way. */
export async function expectNoPageScroll(page: Page) {
  const { scrollWidth, scrollHeight, clientWidth, clientHeight } = await pageExtent(page)
  expect(scrollHeight, 'the page scrolls vertically').toBeLessThanOrEqual(clientHeight + SLACK)
  expect(scrollWidth, 'the page scrolls horizontally').toBeLessThanOrEqual(clientWidth + SLACK)
}

/** Nothing pushes the page wider than the viewport. */
export async function expectNoHorizontalOverflow(page: Page) {
  const { scrollWidth, clientWidth } = await pageExtent(page)
  expect(scrollWidth, 'the page overflows horizontally').toBeLessThanOrEqual(clientWidth + SLACK)
}

/** The element is fully inside the viewport, at the current scroll position. */
export async function expectInViewport(locator: Locator) {
  const box = await boxOf(locator)
  const viewport = locator.page().viewportSize()
  if (!viewport) throw new Error('The page has no viewport')
  const where = `${locator} at ${describe(box)} in ${viewport.width}×${viewport.height}`
  expect(box.x, `${where}: cut off on the left`).toBeGreaterThanOrEqual(-SLACK)
  expect(box.y, `${where}: cut off at the top`).toBeGreaterThanOrEqual(-SLACK)
  expect(right(box), `${where}: cut off on the right`).toBeLessThanOrEqual(viewport.width + SLACK)
  expect(bottom(box), `${where}: cut off at the bottom`).toBeLessThanOrEqual(viewport.height + SLACK)
}

/** `left` sits wholly to the left of `rightSide`, the two sharing some height. */
export async function expectSideBySide(left: Locator, rightSide: Locator) {
  const [a, b] = [await boxOf(left), await boxOf(rightSide)]
  const where = `${left} at ${describe(a)}, ${rightSide} at ${describe(b)}`
  expect(right(a), `${where}: not side by side`).toBeLessThanOrEqual(b.x + SLACK)
  expect(Math.min(bottom(a), bottom(b)) - Math.max(a.y, b.y), `${where}: no shared height`).toBeGreaterThan(0)
}

/** `top` sits wholly above `below`. */
export async function expectStacked(top: Locator, below: Locator) {
  const [a, b] = [await boxOf(top), await boxOf(below)]
  expect(bottom(a), `${top} at ${describe(a)}, ${below} at ${describe(b)}: not stacked`).toBeLessThanOrEqual(b.y + SLACK)
}

/** `inner` lies within `outer`'s box. */
export async function expectInside(inner: Locator, outer: Locator) {
  const [a, b] = [await boxOf(inner), await boxOf(outer)]
  const where = `${inner} at ${describe(a)} in ${outer} at ${describe(b)}`
  expect(a.x, `${where}: sticks out on the left`).toBeGreaterThanOrEqual(b.x - SLACK)
  expect(a.y, `${where}: sticks out at the top`).toBeGreaterThanOrEqual(b.y - SLACK)
  expect(right(a), `${where}: sticks out on the right`).toBeLessThanOrEqual(right(b) + SLACK)
  expect(bottom(a), `${where}: sticks out at the bottom`).toBeLessThanOrEqual(bottom(b) + SLACK)
}

/** The element's centre is on its container's vertical centre line. */
export async function expectCentredIn(inner: Locator, outer: Locator, tolerance = 2) {
  const [a, b] = [await boxOf(inner), await boxOf(outer)]
  const offset = a.x + a.width / 2 - (b.x + b.width / 2)
  expect(Math.abs(offset), `${inner} is ${offset.toFixed(1)}px off centre in ${outer}`).toBeLessThanOrEqual(tolerance)
}

async function pageExtent(page: Page) {
  return page.evaluate(() => {
    const root = document.scrollingElement ?? document.documentElement
    return { scrollWidth: root.scrollWidth, scrollHeight: root.scrollHeight, clientWidth: root.clientWidth, clientHeight: root.clientHeight }
  })
}

const describe = (b: Box) => `(${Math.round(b.x)}, ${Math.round(b.y)}) ${Math.round(b.width)}×${Math.round(b.height)}`
