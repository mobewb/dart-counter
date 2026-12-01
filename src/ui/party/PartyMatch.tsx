import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { Played } from '../../application/achievements'
import { loadHistory } from '../../application/history'
import type { MatchRepository } from '../../application/match-repository'
import type { GuestParty, GuestPartyState } from '../../application/party/guest'
import type { PartyMatchHost } from '../../application/party/host'
import { mayThrow, mayUndo } from '../../application/party/intents'
import type { PartyStore } from '../../application/party/party-store'
import type { PartyPlayer } from '../../application/party/protocol'
import type { Settings } from '../../infrastructure/preferences'
import { ConfirmDialog } from '../ConfirmDialog'
import { MatchScreen, type ExitCopy } from '../GameScreen'
import { useI18n } from '../i18n'
import { useWakeLock } from '../wake-lock'
import { playerStatus } from './player-status'

const END_PARTY: ExitCopy = { title: 'confirmEndParty', hint: 'endPartyHint', confirm: 'endParty', done: 'endParty' }
const LEAVE_PARTY: ExitCopy = {
  title: 'confirmLeaveParty',
  hint: 'leavePartyHint',
  confirm: 'leaveParty',
  done: 'leaveParty',
}

interface HostProps {
  party: PartyMatchHost
  past?: readonly Played[]
  settings: Settings
  /** Takes the party back to the lobby: a rematch, or the admin ending the match. */
  onLobby: () => void
  /** Ends the party. */
  onExit: () => void
}

/**
 * The match on the host's phone. The admin may enter a dart for whichever
 * side is up and undo any dart, across turns; they manage the party from here.
 */
export function HostMatchScreen({ party, past, settings, onLobby, onExit }: HostProps) {
  const { t } = useI18n()
  const { match, players } = useSyncExternalStore(party.subscribe, party.getState)
  // A sleeping host would drop every guest.
  useWakeLock(true)
  const offline = players.filter((player) => player.device === 'guest' && !player.online).map((player) => player.name)
  const status = (
    <>
      {offline.length > 0 && (
        <p className="hint" role="status">
          {t('offlinePlayers', { names: offline.join(', ') })}
        </p>
      )}
      <AdminPanel players={players} onRemove={party.removePlayer} onEndMatch={onLobby} />
    </>
  )
  return (
    <MatchScreen
      match={match}
      onHit={party.throwDart}
      onUndo={party.undo}
      canThrow={match.state.status !== 'finished'}
      canUndo={match.darts.length > 0}
      exit={END_PARTY}
      status={status}
      past={past}
      settings={settings}
      onRematch={onLobby}
      onExit={onExit}
    />
  )
}

interface AdminPanelProps {
  players: PartyPlayer[]
  onRemove: (player: number) => void
  onEndMatch: () => void
}

/** The admin's controls during the match: who is online, removing a guest's phone, ending the match. */
function AdminPanel({ players, onRemove, onEndMatch }: AdminPanelProps) {
  const { t } = useI18n()
  const [removing, setRemoving] = useState<number | null>(null)
  const [ending, setEnding] = useState(false)
  const removed = removing === null ? '' : (players[removing]?.name ?? '')
  return (
    <>
      <details className="party-admin">
        <summary>{t('manageParty')}</summary>
        <ul className="lobby-players" aria-label={t('players')}>
          {players.map((player, i) => (
            <li key={player.name} className="lobby-player">
              <span className="lobby-player__name">
                <strong>{player.name}</strong>
                <small className={`lobby-player__status${player.online ? ' is-online' : ''}`}>
                  {t(playerStatus(player))}
                </small>
              </span>
              {player.device === 'guest' && (
                <span className="lobby-player__actions">
                  <button
                    className="ghost"
                    onClick={() => setRemoving(i)}
                    aria-label={t('remove', { name: player.name })}
                  >
                    ✕
                  </button>
                </span>
              )}
            </li>
          ))}
        </ul>
        <button className="ghost" onClick={() => setEnding(true)}>
          {t('endMatch')}
        </button>
      </details>
      <ConfirmDialog
        open={removing !== null}
        title={t('confirmRemove', { name: removed })}
        confirmLabel={t('remove', { name: removed })}
        cancelLabel={t('cancel')}
        danger
        onConfirm={() => (removing !== null && onRemove(removing), setRemoving(null))}
        onCancel={() => setRemoving(null)}
      >
        {t('removeHint', { name: removed })}
      </ConfirmDialog>
      <ConfirmDialog
        open={ending}
        title={t('confirmEndMatch')}
        confirmLabel={t('endMatch')}
        cancelLabel={t('cancel')}
        danger
        onConfirm={onEndMatch}
        onCancel={() => setEnding(false)}
      >
        {t('endMatchHint')}
      </ConfirmDialog>
    </>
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

/** This phone's history before the match `matchId`, once loaded: to tell what it unlocks. */
function usePast(repository: MatchRepository, matchId: string | null) {
  const [past, setPast] = useState<Played[]>()
  useEffect(() => {
    let active = true
    setPast(undefined)
    loadHistory(repository)
      .then((history) => active && setPast(history.filter((m) => m.id !== matchId)))
      .catch(() => active && setPast([]))
    return () => void (active = false)
  }, [repository, matchId])
  return past
}

interface GuestProps {
  guest: GuestParty
  /** This phone's history: the guest's party matches are kept there (see guestParty). */
  repository: MatchRepository
  /** Where this phone remembers its sound choice. */
  store: PartyStore
  state: GuestPartyState & { match: NonNullable<GuestPartyState['match']> }
  onLeave: () => void
}

/**
 * The match on a guest's phone, rebuilt from the host's snapshots: it enters
 * darts on its side's turn only, and a spectator's phone only watches. The
 * caller stays quiet unless turned on on this phone, which remembers it. Only
 * what the guest's own player unlocks is shown.
 */
export function GuestMatchScreen({ guest, repository, store, state, onLeave }: GuestProps) {
  const { t } = useI18n()
  const { match, matchId, you } = state
  const [sound, setSound] = useState(store.sound)
  const toggleSound = () => {
    setSound(!sound)
    store.saveSound(!sound)
  }
  const past = usePast(repository, matchId)
  // While the host is away, nothing this phone enters would count.
  const away = state.status === 'waitingForHost'
  const myTurn = !away && you !== null && mayThrow(match, you)
  useTurnBuzz(myTurn)

  const status = (
    <div className="party-status">
      {away ? (
        <strong className="chip" role="status">
          {t('waitingForHost')}
        </strong>
      ) : you === null ? (
        <p className="hint">
          <strong>{t('spectator')}</strong> · {t('watching')}
        </p>
      ) : (
        myTurn && (
          <strong className="chip chip--your-turn" role="status">
            {t('yourTurn')}
          </strong>
        )
      )}
      <button className="ghost party-status__sound" aria-pressed={sound} onClick={toggleSound}>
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
      past={you === null ? undefined : past}
      unlocksOf={you ?? undefined}
      settings={{ caller: sound, haptics: sound }}
      onExit={onLeave}
    />
  )
}
