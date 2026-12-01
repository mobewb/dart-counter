import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { MAX_PLAYERS, MAX_TEAMS } from '../../application/match-setup'
import type { MatchSetup } from '../../application/modes'
import type { Bindings } from '../../application/party/bindings'
import { hostLobby, type Handover, type HostLobby as Lobby, type AdminRefusal, type HostLobbyState, type LobbyPlayer, type SavedLobby } from '../../application/party/lobby'
import { openRoom } from '../../application/party/room-code'
import type { PartyTransport } from '../../application/party/transport'
import { loadHostedParty, loadPartyNames, rememberPartyName, saveHostedParty } from '../../infrastructure/preferences'
import { useI18n } from '../i18n'
import { inviteLink } from '../route'
import { GameSettingsCards, Toggle, useGameSettings, type GameSettings } from '../setup-controls'
import { useWakeLock } from '../wake-lock'
import { QrCode } from './QrCode'

type Opening = { status: 'opening' } | { status: 'failed' } | { status: 'open'; lobby: Lobby }

/** The lobby this phone hosted before a reload, if any. */
function savedLobby(): (SavedLobby & { code: string }) | undefined {
  const hosted = loadHostedParty()
  return hosted?.phase === 'lobby' ? hosted : undefined
}

/**
 * Opens a room under a fresh code and runs its lobby, until the screen goes;
 * after a reload, the same room again, with its players. Or runs the lobby
 * the party came back to.
 */
function useLobby(transport: PartyTransport, admin: string, reopened?: Lobby): [Opening, () => void] {
  const [opening, setOpening] = useState<Opening>(reopened ? { status: 'open', lobby: reopened } : { status: 'opening' })
  const [attempt, setAttempt] = useState(0)
  // The admin's name when the room opens; later changes go through the lobby.
  const firstAdmin = useRef(admin)
  useEffect(() => {
    // The party's own lobby, after a match: the app closes it when the party ends.
    if (reopened) return
    let active = true
    let lobby: Lobby | undefined
    const saved = savedLobby()
    setOpening({ status: 'opening' })
    openRoom(transport, { reclaim: saved?.code })
      .then((link) => {
        if (!active) return link.close()
        lobby = hostLobby(link, { admin: firstAdmin.current, restore: saved })
        setOpening({ status: 'open', lobby })
      })
      .catch(() => active && setOpening({ status: 'failed' }))
    return () => {
      active = false
      lobby?.close()
    }
  }, [transport, attempt, reopened])
  return [opening, () => setAttempt((n) => n + 1)]
}

/** The match the admin starts, and the lobby's link and guests it takes over. */
export interface PartyStart extends Handover {
  setup: MatchSetup
  bindings: Bindings
  /** The admin's own player's name, if they play. */
  admin: string | null
}

/** The lobby a party goes back to after a match, for a rematch. */
export interface Reopened {
  lobby: Lobby
  admin: string | null
}

interface Props {
  transport: PartyTransport
  /** The last match's setup, to pre-fill the game settings. */
  initial?: MatchSetup
  /** The party's lobby after a match; none to open a new party. */
  reopened?: Reopened
  onStart: (start: PartyStart) => void
  onLeave: () => void
}

/** The admin's phone before the match: the invite, the game settings and the players. */
export function HostLobby({ transport, initial, reopened, onStart, onLeave }: Props) {
  const { t } = useI18n()
  // After a reload, the admin as they were in the saved lobby.
  const [saved] = useState(savedLobby)
  const savedAdmin = saved?.players.find((p) => p.device === 'host')?.name
  const [admin] = useState(() => reopened?.admin ?? savedAdmin ?? loadPartyNames()[0] ?? t('host'))
  const [opening, retry] = useLobby(transport, admin, reopened?.lobby)
  const playing = reopened ? reopened.admin !== null : saved ? savedAdmin !== undefined : true
  // A sleeping host would drop every guest.
  useWakeLock(true)
  const game = useGameSettings(initial)

  return (
    <main className="screen setup party">
      <header className="topbar">
        <button className="ghost" onClick={onLeave} aria-label={t('back')}>←<span className="label"> {t('back')}</span></button>
        <h1 className="topbar__info"><strong>{t('party')}</strong></h1>
        <span />
      </header>

      {opening.status === 'opening' && <p className="hint" role="status">{t('openingRoom')}</p>}
      {opening.status === 'failed' && (
        <section className="card" role="alert">
          <p>{t('roomFailed')}</p>
          <button className="draw-btn" onClick={retry}>{t('retry')}</button>
        </section>
      )}
      {opening.status === 'open' && <OpenLobby lobby={opening.lobby} admin={admin} playing={playing} game={game} onStart={onStart} />}
    </main>
  )
}

function OpenLobby({ lobby, admin, playing, game, onStart }: { lobby: Lobby; admin: string; playing: boolean; game: GameSettings; onStart: (start: PartyStart) => void }) {
  const { t } = useI18n()
  const state = useSyncExternalStore(lobby.subscribe, lobby.getState)
  // Kept for a reload: the same room and players come back.
  useEffect(() => saveHostedParty({ code: state.code, phase: 'lobby', players: state.players, bindings: state.bindings }), [state])
  const roster = useRoster(state.players.map((p) => p.name))
  const [cannotStart, setCannotStart] = useState(false)
  // The player list locks: the match takes the lobby's link and guests over.
  const start = () => {
    let setup: MatchSetup
    try {
      setup = game.start(roster.request())
    } catch {
      return setCannotStart(true)
    }
    const admin = state.players.find((player) => player.device === 'host')?.name ?? null
    onStart({ setup, bindings: state.bindings, admin, ...lobby.release() })
  }
  return (
    <>
      <Invite code={state.code} />
      <GameSettingsCards settings={game} pickerOpen={false} />
      <Players lobby={lobby} state={state} admin={admin} playing={playing} roster={roster} />
      {roster.sideCount >= 2 && roster.canStart && (
        <section className="card">
          <div className="card__row">
            <h2>{t('whoStarts')}</h2>
            <button className="draw-btn" onClick={roster.draw}>🎲 {t('drawStarter')}</button>
          </div>
          <p className="hint" aria-live="polite">{t('startsFirst').replace('{name}', roster.starterName)}</p>
        </section>
      )}
      {cannotStart && <p className="hint" role="alert">{t('cannotStart')}</p>}
      <button className="cta" onClick={start} disabled={state.players.length === 0 || !roster.canStart}>{t('startMatch')}</button>
    </>
  )
}

function Invite({ code }: { code: string }) {
  const { t } = useI18n()
  const link = inviteLink(location, code)
  const [copied, setCopied] = useState(false)
  const share = async () => {
    try {
      if (navigator.share) return await navigator.share({ title: t('joinParty'), url: link })
      await navigator.clipboard.writeText(link)
      setCopied(true)
    } catch {
      // Share sheet dismissed, or the clipboard refused: the code is still on screen.
    }
  }
  return (
    <section className="card invite">
      <QrCode text={link} label={t('qrCode')} />
      <h2>{t('roomCode')}</h2>
      <output className="room-code" aria-label={t('roomCode')}>{code}</output>
      <p className="hint">{t('inviteHint')}</p>
      <button className="draw-btn" onClick={share}>{t('shareLink')}</button>
      {copied && <p className="hint" role="status">{t('linkCopied')}</p>}
    </section>
  )
}

/**
 * The roster's teams and starter. Teams are kept by name: guests come and go
 * and the order changes, while a player keeps their team.
 */
function useRoster(names: string[]) {
  const [teamPlay, setTeamPlay] = useState(false)
  const [byName, setByName] = useState<Record<string, number>>({})
  const [starter, setStarter] = useState(0)
  const teamCount = Math.min(MAX_TEAMS, names.length)
  const teams = names.map((name, i) => Math.min(byName[name] ?? i % 2, Math.max(teamCount - 1, 0)))
  const teamMode = teamPlay && names.length >= 2
  const usedTeams = [...new Set(teams)].sort((a, b) => a - b)
  const sideCount = teamMode ? usedTeams.length : names.length
  const sideName = (side: number) => (teamMode ? names.filter((_, p) => teams[p] === usedTeams[side]).join(' & ') : (names[side] ?? ''))
  const startingSide = starter < sideCount ? starter : 0
  return {
    teamPlay,
    setTeamPlay,
    teamMode,
    teams,
    cycle: (player: number) => {
      const name = names[player]
      if (name !== undefined) setByName((prev) => ({ ...prev, [name]: (teams[player]! + 1) % teamCount }))
    },
    canStart: !teamMode || usedTeams.length >= 2,
    sideCount,
    starterName: sideName(startingSide),
    draw: () => setStarter(Math.floor(Math.random() * sideCount)),
    /** The players part of the match request, for the admin to start the match with (see useGameSettings().start). */
    request: () => ({ names, teams: teamMode ? teams : undefined, starter: startingSide }),
  }
}

type Roster = ReturnType<typeof useRoster>

function Players({ lobby, state, admin, playing: wasPlaying, roster }: { lobby: Lobby; state: HostLobbyState; admin: string; playing: boolean; roster: Roster }) {
  const { t } = useI18n()
  const [playing, setPlaying] = useState(wasPlaying)
  const [name, setName] = useState(admin)
  const [refusal, setRefusal] = useState<AdminRefusal | null>(null)
  const [newPlayer, setNewPlayer] = useState('')
  const [newTaken, setNewTaken] = useState(false)
  const names = state.players.map((p) => p.name)
  const { teams, cycle, teamMode } = roster
  const full = names.length >= MAX_PLAYERS

  const rename = (next: string) => {
    setName(next)
    if (playing && next.trim()) setRefusal(lobby.setAdmin(next))
  }
  const togglePlaying = (on: boolean) => {
    const refused = lobby.setAdmin(on ? name : null)
    // A full party has no seat for the admin: the toggle stays off.
    setPlaying(on && refused !== 'partyFull')
    setRefusal(refused)
  }
  const add = () => {
    const ok = lobby.addPlayer(newPlayer)
    setNewTaken(!ok && newPlayer.trim() !== '')
    if (ok) setNewPlayer('')
  }
  const fill = (template: string, who: string) => template.replace('{name}', who)

  return (
    <section className="card">
      <h2>{t('players')}</h2>
      <Toggle label={t('imPlaying')} checked={playing} onChange={togglePlaying} />
      {playing && (
        <div className="names">
          <input value={name} maxLength={16} aria-label={t('yourName')} onChange={(e) => rename(e.target.value)} onBlur={() => rememberPartyName(name)} />
        </div>
      )}
      {refusal && <p className="hint" role="alert">{t(refusal === 'nameTaken' ? 'nameTaken' : 'adminPartyFull')}</p>}

      <ul className="lobby-players" aria-label={t('players')}>
        {state.players.map((player, i) => (
          <PlayerRow
            key={player.name}
            player={player}
            index={i}
            count={names.length}
            team={teamMode ? teams[i] : undefined}
            free={state.players.filter((p) => p.device === null).map((p) => p.name)}
            onMove={(to) => lobby.movePlayer(i, to)}
            onRemove={() => lobby.removePlayer(i)}
            onLink={(to) => lobby.link(i, names.indexOf(to))}
            onTeam={() => cycle(i)}
            label={fill}
          />
        ))}
      </ul>

      {full ? <p className="hint">{t('partyFull')}</p> : (
        <div className="names">
          <div className="name-row">
            <input value={newPlayer} maxLength={16} aria-label={t('newPlayer')} placeholder={t('newPlayer')} onChange={(e) => (setNewPlayer(e.target.value), setNewTaken(false))} onKeyDown={(e) => e.key === 'Enter' && add()} />
            <button className="draw-btn" onClick={add} disabled={newPlayer.trim() === ''}>{t('add')}</button>
          </div>
        </div>
      )}
      {newTaken && <p className="hint" role="alert">{t('nameTaken')}</p>}
      {names.length >= 2 && <Toggle label={t('teams')} checked={roster.teamPlay} onChange={roster.setTeamPlay} />}
      {teamMode && !roster.canStart && <p className="hint">{t('needTwoTeams')}</p>}
    </section>
  )
}

interface RowProps {
  player: LobbyPlayer
  index: number
  count: number
  team: number | undefined
  /** The players with no phone yet, a guest can be linked to. */
  free: string[]
  onMove: (to: number) => void
  onRemove: () => void
  onLink: (to: string) => void
  onTeam: () => void
  label: (template: string, name: string) => string
}

function PlayerRow({ player, index, count, team, free, onMove, onRemove, onLink, onTeam, label }: RowProps) {
  const { t } = useI18n()
  const status = player.device === 'host' ? t('host') : player.device === null ? t('noDevice') : player.online ? t('online') : t('offline')
  return (
    <li className="lobby-player">
      <span className="lobby-player__name">
        <strong>{player.name}</strong>
        <small className={`lobby-player__status${player.online ? ' is-online' : ''}`}>{status}</small>
      </span>
      {team !== undefined && (
        <button className={`team-badge team-${team}`} onClick={onTeam} aria-label={`${player.name}, ${t('team')} ${team + 1}. ${t('changeTeam')}`}>T{team + 1}</button>
      )}
      {player.device === 'guest' && free.length > 0 && (
        <select aria-label={label(t('linkTo'), player.name)} value="" onChange={(e) => e.target.value && onLink(e.target.value)}>
          <option value="">{t('linkPlaceholder')}</option>
          {free.map((name) => <option key={name} value={name}>{name}</option>)}
        </select>
      )}
      <span className="lobby-player__actions">
        <button className="ghost" onClick={() => onMove(index - 1)} disabled={index === 0} aria-label={label(t('moveUp'), player.name)}>↑</button>
        <button className="ghost" onClick={() => onMove(index + 1)} disabled={index === count - 1} aria-label={label(t('moveDown'), player.name)}>↓</button>
        {player.device !== 'host' && <button className="ghost" onClick={onRemove} aria-label={label(t('remove'), player.name)}>✕</button>}
      </span>
    </li>
  )
}
