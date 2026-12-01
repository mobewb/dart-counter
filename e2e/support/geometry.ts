import { expect, type Locator, type Page } from '@playwright/test'

/**
 * Layout assertions on what a player sees: element boxes compared with the
 * viewport and with each other, never class names or computed styles.
 */

/** Rounding slack, in CSS pixels, for sub-pixel layouts. */
export const SLACK = 1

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

/** The viewport's size; the page must have one. */
export function viewportOf(page: Page) {
  const viewport = page.viewportSize()
  if (!viewport) throw new Error('The page has no viewport')
  return viewport
}

/** The element is fully inside the viewport, at the current scroll position. */
export async function expectInViewport(locator: Locator) {
  const box = await boxOf(locator)
  const viewport = viewportOf(locator.page())
  const where = `${locator} at ${describe(box)} in ${viewport.width}×${viewport.height}`
  expect(box.x, `${where}: cut off on the left`).toBeGreaterThanOrEqual(-SLACK)
  expect(box.y, `${where}: cut off at the top`).toBeGreaterThanOrEqual(-SLACK)
  expect(right(box), `${where}: cut off on the right`).toBeLessThanOrEqual(viewport.width + SLACK)
  expect(bottom(box), `${where}: cut off at the bottom`).toBeLessThanOrEqual(viewport.height + SLACK)
}

/** `left` sits wholly to the left of `rightSide`, the two sharing some height. */
export async function expectSideBySide(left: Locator, rightSide: Locator) {
  const [a, b] = await Promise.all([boxOf(left), boxOf(rightSide)])
  const where = `${left} at ${describe(a)}, ${rightSide} at ${describe(b)}`
  expect(right(a), `${where}: not side by side`).toBeLessThanOrEqual(b.x + SLACK)
  expect(Math.min(bottom(a), bottom(b)) - Math.max(a.y, b.y), `${where}: no shared height`).toBeGreaterThan(0)
}

/** `top` sits wholly above `below`. */
export async function expectStacked(top: Locator, below: Locator) {
  const [a, b] = await Promise.all([boxOf(top), boxOf(below)])
  expect(bottom(a), `${top} at ${describe(a)}, ${below} at ${describe(b)}: not stacked`).toBeLessThanOrEqual(
    b.y + SLACK,
  )
}

/** `inner` lies within `outer`'s box. */
export async function expectInside(inner: Locator, outer: Locator) {
  const [a, b] = await Promise.all([boxOf(inner), boxOf(outer)])
  const where = `${inner} at ${describe(a)} in ${outer} at ${describe(b)}`
  expect(a.x, `${where}: sticks out on the left`).toBeGreaterThanOrEqual(b.x - SLACK)
  expect(a.y, `${where}: sticks out at the top`).toBeGreaterThanOrEqual(b.y - SLACK)
  expect(right(a), `${where}: sticks out on the right`).toBeLessThanOrEqual(right(b) + SLACK)
  expect(bottom(a), `${where}: sticks out at the bottom`).toBeLessThanOrEqual(bottom(b) + SLACK)
}

/** The element's centre is on its container's vertical centre line. */
export async function expectCentredIn(inner: Locator, outer: Locator, tolerance = 2) {
  expectCentred(await boxOf(inner), await boxOf(outer), `${inner} in ${outer}`, tolerance)
}

/** The element is no wider than `max` and centred on the screen. */
export async function expectCappedAndCentred(locator: Locator, max: number, tolerance = 2) {
  const box = await boxOf(locator)
  const { width, height } = viewportOf(locator.page())
  expect(box.width, `${locator} is ${Math.round(box.width)}px wide`).toBeLessThanOrEqual(max + SLACK)
  expectCentred(box, { x: 0, y: 0, width, height }, `${locator} on the screen`, tolerance)
}

/** Every element is at least `min` pixels tall, measured in one round trip. */
export async function expectAllAtLeastTall(items: Locator, min: number) {
  const heights = await items.evaluateAll((elements) =>
    elements.map((element) => ({ name: element.textContent ?? '', height: element.getBoundingClientRect().height })),
  )
  for (const { name, height } of heights) expect(height, `${name} is too short`).toBeGreaterThanOrEqual(min)
}

/** How many columns the elements are laid out in: their distinct left edges. */
export async function columnCount(items: Locator) {
  const lefts: number[] = []
  for (const item of await items.all()) {
    const { x } = await boxOf(item)
    if (!lefts.some((left) => Math.abs(left - x) <= SLACK)) lefts.push(x)
  }
  return lefts.length
}

function expectCentred(inner: Box, outer: Box, what: string, tolerance: number) {
  const offset = inner.x + inner.width / 2 - (outer.x + outer.width / 2)
  expect(Math.abs(offset), `${what}: ${offset.toFixed(1)}px off centre`).toBeLessThanOrEqual(tolerance)
}

async function pageExtent(page: Page) {
  return page.evaluate(() => {
    const root = document.scrollingElement ?? document.documentElement
    return {
      scrollWidth: root.scrollWidth,
      scrollHeight: root.scrollHeight,
      clientWidth: root.clientWidth,
      clientHeight: root.clientHeight,
    }
  })
}

const describe = (b: Box) => `(${Math.round(b.x)}, ${Math.round(b.y)}) ${Math.round(b.width)}×${Math.round(b.height)}`
