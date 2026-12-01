import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { Played } from '../../application/achievements'
import type { GuestParty, GuestPartyState } from '../../application/party/guest'
import type { HostParty } from '../../application/party/host'
import { hostPlayers, mayThrow, mayUndo } from '../../application/party/intents'
import type { Settings } from '../../infrastructure/preferences'
import { MatchScreen, type ExitCopy } from '../GameScreen'
import { useI18n } from '../i18n'
import { useWakeLock } from '../wake-lock'

const END_PARTY: ExitCopy = { title: 'confirmEndParty', hint: 'endPartyHint', confirm: 'endParty', done: 'endParty' }
const LEAVE_PARTY: ExitCopy = { title: 'confirmLeaveParty', hint: 'leavePartyHint', confirm: 'leaveParty', done: 'leaveParty' }

interface HostProps {
  party: HostParty
  past?: readonly Played[]
  settings: Settings
  /** Ends the party. */
  onExit: () => void
}

/**
 * The match on the host's phone: the admin enters the darts of the players
 * no guest's phone holds (their own among them), on those players' turns.
 */
export function HostMatch({ party, past, settings, onExit }: HostProps) {
  const { t } = useI18n()
  const { match, players } = useSyncExternalStore(party.subscribe, party.getState)
  const mine = hostPlayers(players)
  // A sleeping host would drop every guest.
  useWakeLock(true)
  const offline = players.filter((player) => player.guest && !player.online).map((player) => player.name)
  const status = offline.length > 0 && (
    <div className="party-status">
      <p className="hint" role="status">{t('offlinePlayers').replace('{names}', offline.join(', '))}</p>
    </div>
  )
  return (
    <MatchScreen
      match={match}
      onHit={party.throwDart}
      onUndo={party.undo}
      canThrow={mine.some((player) => mayThrow(match, player))}
      canUndo={mine.some((player) => mayUndo(match, player))}
      exit={END_PARTY}
      status={status}
      past={past}
      settings={settings}
      onExit={onExit}
    />
  )
}

/** Buzzes the phone as its turn starts. */
function useTurnBuzz(myTurn: boolean) {
  const was = useRef(false)
  useEffect(() => {
    if (myTurn && !was.current) navigator.vibrate?.([80, 60, 80])
    was.current = myTurn
  }, [myTurn])
}

interface GuestProps {
  guest: GuestParty
  state: GuestPartyState & { match: NonNullable<GuestPartyState['match']> }
  onLeave: () => void
}

/**
 * The match on a guest's phone, rebuilt from the host's snapshots: it enters
 * darts on its side's turn only, and a spectator's phone only watches. The
 * caller stays quiet unless turned on on this phone.
 */
export function GuestMatch({ guest, state, onLeave }: GuestProps) {
  const { t } = useI18n()
  const { match, matchId, you } = state
  const [sound, setSound] = useState(false)
  // While the host is away, nothing this phone enters would count.
  const away = state.status === 'waitingForHost'
  const myTurn = !away && you !== null && mayThrow(match, you)
  useTurnBuzz(myTurn)

  const status = (
    <div className="party-status">
      {away ? (
        <strong className="chip" role="status">{t('waitingForHost')}</strong>
      ) : you === null ? (
        <p className="hint"><strong>{t('spectator')}</strong> · {t('watching')}</p>
      ) : (
        myTurn && <strong className="chip chip--your-turn" role="status">{t('yourTurn')}</strong>
      )}
      <button className="ghost party-status__sound" aria-pressed={sound} onClick={() => setSound((on) => !on)}>
        <span aria-hidden="true">{sound ? '🔊' : '🔈'}</span> {t('soundHere')}
      </button>
    </div>
  )

  return (
    <MatchScreen
      key={matchId}
      match={match}
      onHit={guest.throwDart}
      onUndo={guest.undo}
      canThrow={myTurn}
      canUndo={!away && you !== null && mayUndo(match, you)}
      exit={LEAVE_PARTY}
      status={status}
      settings={{ caller: sound, haptics: sound }}
      onExit={onLeave}
    />
  )
}
