import { useCallback, useEffect, useState } from 'react'
import type { Played } from './application/achievements'
import { loadHistory } from './application/history'
import type { Match } from './application/match'
import { leaveMatch, newCurrentMatch, resumeMatch, saveProgress } from './application/match-persistence'
import type { CurrentMatch, MatchRepository } from './application/match-repository'
import { rematch as dealRematch } from './application/match-setup'
import type { MatchSetup } from './application/modes'
import { reopenHostedMatch, type HostedMatch } from './application/party/hosting'
import type { PartyStore } from './application/party/party-store'
import type { PartyTransport } from './application/party/transport'
import { requestPersistentStorage } from './infrastructure/persistent-storage'
import { loadLastSetup, loadSettings, saveLastSetup, saveSettings, type Settings } from './infrastructure/preferences'
import { CelebrateProvider } from './ui/celebrate'
import { GameScreen } from './ui/GameScreen'
import { History } from './ui/History'
import { I18nProvider } from './ui/i18n'
import { HostLobby, type PartyStart } from './ui/party/HostLobby'
import { JoinParty } from './ui/party/JoinParty'
import { HostMatchScreen } from './ui/party/PartyMatch'
import { useHostedParty } from './ui/party/use-hosted-party'
import { useRoute } from './ui/route'
import { Setup } from './ui/Setup'

/** Saving is best effort: the match goes on if storage fails. */
const warn = (error: unknown) => console.warn('Could not save the match', error)

interface Props {
  repository: MatchRepository
  /** How the phones of a party reach each other. */
  transport: PartyTransport
  /** What this phone keeps of parties over reloads. */
  partyStore: PartyStore
}

export function App({ repository, transport, partyStore }: Props) {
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
  const hosted = useHostedParty(repository, partyStore)
  const { resume } = hosted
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
    let reopened: HostedMatch | null = null
    resumeMatch(repository)
      .then(async (match) => {
        if (!active || !match) return
        reopened = await reopenHostedMatch(transport, partyStore, { repository, current: match })
        if (!active) return reopened?.party.close()
        resume(reopened)
        setCurrent(match)
      })
      .catch(warn)
      .finally(() => active && setResuming(false))
    return () => {
      active = false
      reopened?.party.close()
    }
  }, [repository, transport, partyStore, resume])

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
  const startParty = (party: PartyStart) => hosted.start(party, start(party.setup))
  const partyToLobby = () => {
    hosted.toLobby()
    exit()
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
    hosted.end()
    exit()
  }

  return (
    <I18nProvider>
      <CelebrateProvider>
        {route.screen === 'join' ? (
          <JoinParty
            key={joinKey}
            transport={transport}
            repository={repository}
            store={partyStore}
            code={route.code}
            onJoined={joined}
            onLeave={leaveJoin}
          />
        ) : hosted.match && current ? (
          <HostMatchScreen
            key={current.id}
            party={hosted.match.party}
            past={past}
            settings={settings}
            onLobby={partyToLobby}
            onExit={endParty}
          />
        ) : hosted.hosting ? (
          <HostLobby
            transport={transport}
            store={partyStore}
            initial={last}
            reopened={hosted.reopened ?? undefined}
            onStart={startParty}
            onLeave={hosted.leaveLobby}
          />
        ) : resuming ? null : showHistory && !current ? (
          <History repository={repository} onBack={() => setShowHistory(false)} />
        ) : !current ? (
          <Setup
            initial={last}
            onStart={start}
            onHistory={() => setShowHistory(true)}
            settings={settings}
            onSettings={changeSettings}
            onHostParty={hosted.host}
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
