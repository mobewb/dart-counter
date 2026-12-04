/**
 * The device matrix of the browser tests: one Playwright project per device
 * and orientation. Specs read the device under test through the `device`
 * fixture (see `./test.ts`) and skip the devices they don't cover.
 */

export type Orientation = 'portrait' | 'landscape'

/**
 * What the device is, which decides the layout it should get:
 * - `phone`: the main platform, guarded by the regression tests;
 * - `tablet`: the tablet layouts of spec #10;
 * - `small-tablet`: a landscape tablet too narrow for two columns, which keeps the stacked layout.
 */
export type DeviceKind = 'phone' | 'tablet' | 'small-tablet'

export interface Device {
  /** The Playwright project name, e.g. `ipad-mini-landscape`. */
  name: string
  kind: DeviceKind
  orientation: Orientation
  viewport: { width: number; height: number }
}

/** A device held in portrait, as its maker lists it (width < height). */
interface Model {
  name: string
  kind: DeviceKind
  width: number
  height: number
}

const PHONE: Model = { name: 'phone', kind: 'phone', width: 390, height: 844 }
/** A large phone: held sideways, it is over 900px wide but under 520px tall, so it keeps the phone layouts. */
const LARGE_PHONE: Model = { name: 'large-phone', kind: 'phone', width: 430, height: 932 }
const TABLETS: Model[] = [
  { name: 'ipad-mini', kind: 'tablet', width: 744, height: 1133 },
  { name: 'ipad-10', kind: 'tablet', width: 820, height: 1180 },
  { name: 'ipad-pro-13', kind: 'tablet', width: 1032, height: 1376 },
  { name: 'android-tablet', kind: 'tablet', width: 800, height: 1280 },
]

const turned = (model: Model, orientation: Orientation): Device => ({
  name: `${model.name}-${orientation}`,
  kind: model.kind,
  orientation,
  viewport:
    orientation === 'portrait'
      ? { width: model.width, height: model.height }
      : { width: model.height, height: model.width },
})

const bothWays = (model: Model) => [turned(model, 'portrait'), turned(model, 'landscape')]

export const devices: Device[] = [
  ...bothWays(PHONE),
  turned(LARGE_PHONE, 'landscape'),
  ...TABLETS.flatMap(bothWays),
  // Landscape, but under 900px wide and over 520px tall: between the landscape layout's bounds.
  {
    name: 'small-tablet-landscape',
    kind: 'small-tablet',
    orientation: 'landscape',
    viewport: { width: 800, height: 600 },
  },
]

/** The device gets the tablet layouts of spec #10, in either orientation. */
export const isTablet = (device: Device) => device.kind === 'tablet'
/** A tablet held upright: the tablet portrait layout. */
export const isTabletPortrait = (device: Device) => isTablet(device) && device.orientation === 'portrait'
/** A tablet held sideways: the shared landscape layout, two columns. */
export const isTabletLandscape = (device: Device) => isTablet(device) && device.orientation === 'landscape'

/** The phone in portrait: the reference the tablet layouts are compared with. */
export const phonePortrait = turned(PHONE, 'portrait')

/** The browser every device runs in: settings shared by all the projects, and by any extra context a spec opens. */
export const browserDefaults = {
  locale: 'en-US',
  // Settles the layout: no entrance animation or transition to wait for.
  reducedMotion: 'reduce',
  // Each test starts from a fresh browser, offline cache included.
  serviceWorkers: 'block',
} as const

/** The context options that emulate the device: its viewport, as a touch screen. */
export const emulate = (device: Device) => ({ viewport: device.viewport, isMobile: true, hasTouch: true })

/** Whether the device gets the phone portrait layout. */
export const isPhonePortrait = (device: Device) => device.kind === 'phone' && device.orientation === 'portrait'
