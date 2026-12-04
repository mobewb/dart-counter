import { BOARD_DARTS, dartScore, type Dart } from '../shared-kernel/dart'
import { compareLexicographic } from '../shared-kernel/numbers'

/** Preferred finishing doubles, easiest to set up first. */
const DOUBLE_PREFERENCE = [20, 16, 8, 10, 12, 18, 4, 6, 14, 2, 22, 24, 26, 28, 30, 32, 34, 36, 38, 40, 50]

function routes(remaining: number, dartsLeft: number, doubleOut: boolean): Dart[][] {
  const found: Dart[][] = []
  const walk = (left: number, depth: number, path: Dart[]) => {
    for (const dart of BOARD_DARTS) {
      const score = dartScore(dart)
      if (score === left && (!doubleOut || dart.multiplier === 2)) found.push([...path, dart])
      else if (score < left && depth > 1) walk(left - score, depth - 1, [...path, dart])
    }
  }
  walk(remaining, dartsLeft, [])
  return found
}

function rank(route: Dart[]): number[] {
  const setup = route.slice(0, -1)
  const last = route.at(-1)!
  const bullSetups = setup.filter((dart) => dart.segment === 25).length
  const double = DOUBLE_PREFERENCE.indexOf(dartScore(last))
  // Setup darts thrown highest-scoring first.
  return [route.length, bullSetups, double, ...setup.map((dart) => -dartScore(dart))]
}

/**
 * Suggests the best way to finish `remaining` within `dartsLeft` darts, or
 * null when no finish exists. Heuristic, not a lookup of professional routes:
 * fewest darts first, then avoid bull setups, then the easiest finishing double.
 */
export function checkout(remaining: number, doubleOut: boolean, dartsLeft = 3): Dart[] | null {
  // The highest finish: 170 on double out (T20 T20 Bull), 180 on single out (three T20).
  if (remaining < 1 || remaining > (doubleOut ? 170 : 180)) return null
  const candidates = routes(remaining, dartsLeft, doubleOut).filter((route) => {
    // Canonical order only: setup darts sorted high to low avoids permutations.
    const setup = route.slice(0, -1).map(dartScore)
    return setup.every((score, i) => i === 0 || setup[i - 1]! >= score)
  })
  if (candidates.length === 0) return null
  return candidates.reduce((best, route) => (compareLexicographic(rank(route), rank(best)) < 0 ? route : best))
}
