import { useEffect } from 'react'

/**
 * Keeps the screen on while `enabled`. The browser lets the lock go whenever
 * the page is hidden, so it is asked again each time the page shows.
 */
export function useWakeLock(enabled: boolean) {
  useEffect(() => {
    if (!enabled) return
    let active = true
    let lock: WakeLockSentinel | null = null
    const request = () => {
      if (document.visibilityState !== 'visible' || (lock && !lock.released)) return
      navigator.wakeLock
        ?.request('screen')
        .then((l) => (active ? (lock = l) : void l.release().catch(() => {})))
        .catch(() => {})
    }
    request()
    document.addEventListener('visibilitychange', request)
    return () => {
      active = false
      document.removeEventListener('visibilitychange', request)
      lock?.release().catch(() => {})
    }
  }, [enabled])
}
