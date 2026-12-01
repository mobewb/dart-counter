import { useEffect, useState } from 'react'
import type { Played } from '../application/achievements'
import { loadHistory } from '../application/history'
import type { MatchRepository } from '../application/match-repository'

/**
 * This device's history before the match `matchId`, once loaded: to tell what
 * the match unlocks. Undefined while loading, and when `wanted` is false
 * (nothing is loaded then).
 */
export function usePast(repository: MatchRepository, matchId: string | null, wanted = true): Played[] | undefined {
  // Kept with the match it was loaded for, so a new match never shows the last one's history.
  const [loaded, setLoaded] = useState<{ matchId: string | null; past: Played[] }>()
  useEffect(() => {
    if (!wanted) return
    let active = true
    const done = (past: Played[]) => {
      if (active) setLoaded({ matchId, past })
    }
    loadHistory(repository)
      .then((history) => done(history.filter((m) => m.id !== matchId)))
      .catch(() => done([]))
    return () => {
      active = false
    }
  }, [repository, matchId, wanted])
  return wanted && loaded?.matchId === matchId ? loaded.past : undefined
}
