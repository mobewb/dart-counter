import { useEffect, useLayoutEffect, useRef } from 'react'

/**
 * The phone's Back button (Android's back gesture, the browser's Back) inside
 * the app. Screens follow the app's state, not the address bar, so on its own
 * Back would leave the app from any screen: a blank page, or the PWA closed.
 *
 * While a screen that has a way back is open (history, a match, the join
 * screen…), one extra history entry sits on top of the page's own. Back pops
 * it and runs that screen's back action instead of leaving; once the app is
 * back on its first screen, the entry is taken away again, so Back there
 * leaves the app as everywhere else.
 *
 * Chrome skips, on Back, an entry whose page added the next one without a tap
 * or key press since it last added one, and so leaves the app. So each extra
 * entry is added on a tap of its own: when Back opens something instead of
 * closing the screen (a match's quit question), the entry comes back at the
 * player's next tap, and until then Back leaves the app.
 *
 * A reload leaves the entry under the extra one on the page from before it:
 * Back there loads the app again, on the same screen, before Back leaves.
 */

/** The back actions of the screens open, the last registered on top. */
const actions: (() => void)[] = []
/** Whether the app's extra entry is in the history, on top. */
let extraEntry = false
/** A `history.back()` of ours is on its way: its popstate is not the player's. */
let dropping = false
/** The page's address as the app means it: a traversal restores it, so the route never follows the history. */
let appUrl = ''

function start() {
  appUrl = location.href
  window.addEventListener('popstate', () => {
    // Both entries are the app's: whatever their address, it stays the app's own.
    if (location.href !== appUrl) history.replaceState(history.state, '', appUrl)
    // Chrome counts only the taps made since the page came to its current entry.
    tapped = false
    if (dropping) {
      dropping = false
    } else if (extraEntry) {
      extraEntry = false
      actions.at(-1)?.()
    }
    syncEntry()
  })
  // Capture: a tap counts before the screen it opens registers its back action.
  for (const type of ['pointerup', 'touchend', 'mousedown', 'keydown']) window.addEventListener(type, onGesture, true)
  // A link opened in the app's tab (an invite link) changes the address on its own.
  window.addEventListener('hashchange', () => {
    if (!dropping) appUrl = location.href
  })
}

/**
 * Whether the player tapped or pressed a key since the app last added an entry
 * or came back to one: an entry added now is one Chrome will not skip on Back.
 * Escape grants no activation, so it does not count.
 */
let tapped = false
function onGesture(event: Event) {
  if (event instanceof KeyboardEvent && event.key === 'Escape') return
  tapped = true
  syncEntry()
}

let syncing = false
/** Brings the extra entry in line with the screens open, once their effects have run. */
function syncEntry() {
  if (syncing) return
  syncing = true
  queueMicrotask(() => {
    syncing = false
    // Wait for our own Back to land before touching the history again.
    if (dropping) return
    if (actions.length > 0 && !extraEntry) {
      // Back to it at the next tap (onGesture).
      if (!tapped) return
      history.pushState(history.state, '', appUrl)
      extraEntry = true
      tapped = false
    } else if (actions.length === 0 && extraEntry) {
      extraEntry = false
      dropping = true
      history.back()
    }
  })
}

/** Changes the address bar's URL in place, keeping Back's extra entry. Use it instead of `history.replaceState`. */
export function replaceUrl(next: string): void {
  history.replaceState(history.state, '', next)
  appUrl = location.href
}

/**
 * Runs `onBack` when the player presses Back while this screen is open,
 * instead of leaving the app. `null` lets Back through, as on the first screen.
 * Put it on the screen itself, not on what wraps it: the last one registered handles Back.
 */
export function useBack(onBack: (() => void) | null): void {
  const latest = useRef(onBack)
  useLayoutEffect(() => {
    latest.current = onBack
  })
  const active = onBack !== null
  useEffect(() => {
    if (!active) return
    const action = () => latest.current?.()
    actions.push(action)
    syncEntry()
    return () => {
      actions.splice(actions.indexOf(action), 1)
      syncEntry()
    }
  }, [active])
}

// Last: start() uses everything above.
if (typeof window !== 'undefined') start()
