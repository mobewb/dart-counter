import { useCallback, useEffect, useState } from 'react'
import type { Played } from './application/achievements'
import { loadHistory } from './application/history'
import type { Match } from './application/match'
import { leaveMatch, newCurrentMatch, resumeMatch, saveProgress } from './application/match-persistence'
import type { CurrentMatch, MatchRepository } from './application/match-repository'
import { rematch as dealRematch } from './application/match-setup'
import type { MatchSetup } from './application/modes'
import { hostParty, type HostParty } from './application/party/host'
import { openRoom } from './application/party/room-code'
import type { PartyTransport } from './application/party/transport'
import { requestPersistentStorage } from './infrastructure/persistent-storage'
import { clearHostedParty, loadHostedParty, loadLastSetup, loadSettings, saveHostedParty, saveLastSetup, saveSettings, type Settings } from './infrastructure/preferences'
import { CelebrateProvider } from './ui/celebrate'
import { GameScreen } from './ui/GameScreen'
import { History } from './ui/History'
import { I18nProvider } from './ui/i18n'
import { hostLobby } from './application/party/lobby'
import { HostLobby, type PartyStart, type Reopened } from './ui/party/HostLobby'
import { JoinParty } from './ui/party/JoinParty'
import { HostMatch } from './ui/party/PartyMatch'
import { useRoute } from './ui/route'
import { Setup } from './ui/Setup'

/** Saving is best effort: the match goes on if storage fails. */
const warn = (error: unknown) => console.warn('Could not save the match', error)

interface Props {
  repository: MatchRepository
  /** How the phones of a party reach each other. */
  transport: PartyTransport
}

export function App({ repository, transport }: Props) {
  const [route, go] = useRoute()
  /** The room this phone joined by typing its code: the code then put in the address bar keeps the same join screen. */
  const [typedRoom, setTypedRoom] = useState<string | null>(null)
  const joinKey = route.screen === 'join' && route.code !== null && route.code !== typedRoom ? route.code : 'typed'
  const joined = (code: string) => {
    if (route.screen === 'join' && route.code === code) return
    setTypedRoom(code)
    go({ screen: 'join', code })
  }
  const leaveJoin = () => {
    setTypedRoom(null)
    go({ screen: 'home' })
  }
  // Back to the lobby this phone hosted before a reload.
  const [hosting, setHosting] = useState(() => loadHostedParty()?.phase === 'lobby')
  /** The party this phone hosts, once its match started. */
  const [party, setParty] = useState<HostParty | null>(null)
  /** The admin's own player's name in the party, if they play. */
  const [partyAdmin, setPartyAdmin] = useState<string | null>(null)
  /** The party's lobby, back after a match. */
  const [reopened, setReopened] = useState<Reopened | null>(null)
  const [current, setCurrent] = useState<CurrentMatch | null>(null)
  const [resuming, setResuming] = useState(true)
  const [showHistory, setShowHistory] = useState(false)
  const [last, setLast] = useState<MatchSetup | undefined>(() => loadLastSetup())
  const [settings, setSettings] = useState<Settings>(() => loadSettings())
  const changeSettings = (next: Settings) => {
    setSettings(next)
    saveSettings(next)
  }

  // Pick up the match in progress after a refresh; a party's, under the same room code, so its links keep working.
  useEffect(() => {
    let active = true
    let reopened: HostParty | undefined
    const reopen = async (match: CurrentMatch) => {
      const hosted = loadHostedParty()
      if (hosted?.phase !== 'match' || hosted.matchId !== match.id) return
      try {
        const link = await openRoom(transport, { reclaim: hosted.code })
        if (!active) return link.close()
        reopened = hostParty(link, { repository, current: match, bindings: hosted.bindings })
        setParty(reopened)
        setPartyAdmin(hosted.admin)
      } catch (error) {
        // The room is lost: the match goes on, on this phone alone.
        console.warn('Could not reopen the party', error)
        clearHostedParty()
      }
    }
    resumeMatch(repository)
      .then(async (match) => {
        if (!active || !match) return
        await reopen(match)
        if (active) setCurrent(match)
      })
      .catch(warn)
      .finally(() => active && setResuming(false))
    return () => {
      active = false
      reopened?.close()
    }
  }, [repository, transport])

  // The history before the match being played, to tell what it unlocks.
  const [past, setPast] = useState<Played[]>()
  const currentId = current?.id
  useEffect(() => {
    if (!currentId) return
    let active = true
    setPast(undefined)
    loadHistory(repository)
      .then((history) => active && setPast(history.filter((m) => m.id !== currentId)))
      .catch(() => active && setPast([]))
    return () => void (active = false)
  }, [repository, currentId])

  const start = (setup: MatchSetup) => {
    const match = newCurrentMatch(setup)
    setCurrent(match)
    setLast(setup)
    saveLastSetup(setup)
    requestPersistentStorage()
    repository.saveCurrent(match).catch(warn)
    return match
  }

  // The host's phone keeps the match as on a single device; the party sends it to the guests.
  const startParty = ({ setup, link, guests, bindings, admin }: PartyStart) => {
    const match = start(setup)
    setParty(hostParty(link, { repository, current: match, bindings, guests }))
    saveHostedParty({ code: link.code, phase: 'match', matchId: match.id, bindings, admin })
    setPartyAdmin(admin)
    setReopened(null)
    setHosting(false)
  }

  // A rematch, or the admin ending the match: the party goes back to its lobby, where new guests can join.
  const partyToLobby = () => {
    if (!party) return
    const { match, bindings } = party.getState()
    const { link, guests } = party.toLobby()
    const lobby = hostLobby(link, { admin: partyAdmin, roster: { names: match.setup.names, bindings, guests } })
    setReopened({ lobby, admin: partyAdmin })
    setHosting(true)
    setParty(null)
    exit()
  }
  const leaveLobby = () => {
    reopened?.lobby.close()
    setReopened(null)
    clearHostedParty()
    setHosting(false)
  }

  const record = useCallback(
    (match: Match) => {
      if (current) saveProgress(repository, current, match).catch(warn)
    },
    [current, repository],
  )

  // The finished match is already in the history; a rematch is a new match.
  const rematch = () => current && start(dealRematch(current.setup))
  const exit = () => {
    leaveMatch(repository).catch(warn)
    setCurrent(null)
  }
  const endParty = () => {
    party?.close()
    clearHostedParty()
    setParty(null)
    exit()
  }

  return (
    <I18nProvider>
      <CelebrateProvider>
        {route.screen === 'join' ? (
          <JoinParty key={joinKey} transport={transport} repository={repository} code={route.code} onJoined={joined} onLeave={leaveJoin} />
        ) : party && current ? (
          <HostMatch key={current.id} party={party} past={past} settings={settings} admin={partyAdmin} onLobby={partyToLobby} onExit={endParty} />
        ) : hosting ? (
          <HostLobby transport={transport} initial={last} reopened={reopened ?? undefined} onStart={startParty} onLeave={leaveLobby} />
        ) : resuming ? null : showHistory && !current ? (
          <History repository={repository} onBack={() => setShowHistory(false)} />
        ) : !current ? (
          <Setup
            initial={last}
            onStart={start}
            onHistory={() => setShowHistory(true)}
            settings={settings}
            onSettings={changeSettings}
            onHostParty={() => setHosting(true)}
            onJoinParty={() => go({ screen: 'join', code: null })}
          />
        ) : (
          <GameScreen
            key={current.id}
            setup={current.setup}
            initialDarts={current.darts}
            onProgress={record}
            past={past}
            settings={settings}
            onRematch={rematch}
            onExit={exit}
          />
        )}
      </CelebrateProvider>
    </I18nProvider>
  )
}
