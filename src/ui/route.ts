import { useEffect, useState } from 'react'
import { readRoomCode } from '../application/party/room-code'
import { replaceUrl } from './back'

/**
 * The app has no router: screens follow its state. The one exception is the
 * invite link, `…/#/join/<CODE>`, which a guest's phone opens from a QR code.
 * A hash survives any base path the app is deployed under.
 */
export type Route = { screen: 'home' } | { screen: 'join'; code: string | null }

const JOIN = '#/join'

export function parseRoute(hash: string): Route {
  if (hash !== JOIN && !hash.startsWith(`${JOIN}/`)) return { screen: 'home' }
  return { screen: 'join', code: readRoomCode(decodeURIComponent(hash.slice(JOIN.length + 1))) ?? null }
}

/** The link a guest opens to join the room `code`. */
export function inviteLink({ origin, pathname }: Pick<Location, 'origin' | 'pathname'>, code: string): string {
  return `${origin}${pathname}${JOIN}/${code}`
}

/** The route in the address bar, following its changes. */
export function useRoute(): [Route, (route: Route) => void] {
  const [route, setRoute] = useState(() => parseRoute(location.hash))
  useEffect(() => {
    const onChange = () => setRoute(parseRoute(location.hash))
    window.addEventListener('hashchange', onChange)
    return () => window.removeEventListener('hashchange', onChange)
  }, [])
  const go = (next: Route) => {
    const hash = next.screen === 'home' ? '' : next.code ? `${JOIN}/${next.code}` : JOIN
    // Replaced, not pushed: Back follows the screens (see back.ts), not the address bar.
    replaceUrl(`${location.pathname}${location.search}${hash}`)
    setRoute(next)
  }
  return [route, go]
}
