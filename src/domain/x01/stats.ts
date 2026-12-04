import { perThree } from '../shared-kernel/numbers'
/** Points per 3 darts, counting darts of busted turns but not their points. */
export function threeDartAverage({ pointsScored, dartsThrown }: { pointsScored: number; dartsThrown: number }): number {
  return perThree(pointsScored, dartsThrown)
}
