export type Multiplier = 1 | 2 | 3

/** segment: 0 = miss, 1-20 = numbered segments, 25 = bull (double = 50). */
export interface Dart {
  segment: number
  multiplier: Multiplier
}

export function dartScore(dart: Dart): number {
  return dart.segment * dart.multiplier
}

export function isValidDart({ segment, multiplier }: Dart): boolean {
  if (segment === 0) return multiplier === 1
  if (segment === 25) return multiplier !== 3
  return Number.isInteger(segment) && segment >= 1 && segment <= 20
}

const SEGMENTS = [...Array.from({ length: 20 }, (_, i) => i + 1), 25]
const MULTIPLIERS: Multiplier[] = [1, 2, 3]

/** Every dart on the board, misses aside: by segment, then single, double, treble. */
export const BOARD_DARTS: readonly Dart[] = SEGMENTS.flatMap((segment) =>
  MULTIPLIERS.map((multiplier) => ({ segment, multiplier })),
).filter(isValidDart)
