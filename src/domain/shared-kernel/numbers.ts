/** Orders number lists element by element, a missing element counting as 0. */
export function compareLexicographic(a: readonly number[], b: readonly number[]): number {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const diff = (a[i] ?? 0) - (b[i] ?? 0)
    if (diff !== 0) return diff
  }
  return 0
}

/** A total per 3 darts, 0 before the first dart. */
export function perThree(total: number, darts: number): number {
  return darts === 0 ? 0 : (total / darts) * 3
}
