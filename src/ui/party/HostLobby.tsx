import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import {
  defaultTeam,
  drawStarter,
  MAX_PLAYERS,
  MAX_TEAMS,
  nextTeam,
  pickSides,
  sideNames,
} from '../../application/match-setup'
import type { MatchSetup } from '../../application/modes'
import type { Bindings } from '../../application/party/bindings'
import { hostedLobby, openLobbyRoom, savedLobby } from '../../application/party/hosting'
import {
  adminOf,
  type AdminRefusal,
  type Handover,
  type HostLobbyState,
  type PartyLobby,
} from '../../application/party/lobby'
import type { PartyStore } from '../../application/party/party-store'
import type { PartyPlayer } from '../../application/party/protocol'
import { isTransportError, type PartyTransport } from '../../application/party/transport'
import { useBack } from '../back'
import { useI18n } from '../i18n'
import { inviteLink } from '../route'
import { GameSettingsCards, Toggle, useGameSettings, type GameSettings } from '../setup-controls'
import { useWakeLock } from '../wake-lock'
import { playerStatus } from './player-status'
import { QrCode } from './QrCode'

/** Why there is no lobby: its room could not be opened, this build has no parties, or the room was lost once open. */
type Failure = 'roomFailed' | 'partiesUnavailable' | 'roomLost'
type Opening = { status: 'opening' } | { status: 'failed'; why: Failure } | { status: 'open'; lobby: PartyLobby }

/**
 * Opens a room under a fresh code and runs its lobby, until the screen goes;
 * after a reload, the same room again, with its players. Or runs the lobby
 * the party came back to. A lobby whose room is lost fails; trying again
 * opens a fresh room.
 */
function useLobby(
  transport: PartyTransport,
  store: PartyStore,
  admin: string,
  reopened?: PartyLobby,
): [Opening, () => void] {
  const [opening, setOpening] = useState<Opening>(
    reopened ? { status: 'open', lobby: reopened } : { status: 'opening' },
  )
  const [attempt, setAttempt] = useState(0)
  // The admin's name when the room opens; later changes go through the lobby.
  const firstAdmin = useRef(admin)
  useEffect(() => {
    // The party's own lobby, after a match: the app closes it when the party ends.
    if (reopened && attempt === 0) return
    let active = true
    let lobby: PartyLobby | undefined
    setOpening({ status: 'opening' })
    openLobbyRoom(transport, store)
      .then(({ link, restore }) => {
        if (!active) return link.close()
        lobby = hostedLobby(link, store, { admin: firstAdmin.current, restore })
        setOpening({ status: 'open', lobby })
      })
      .catch(
        (error: unknown) =>
          active &&
          setOpening({
            status: 'failed',
            why: isTransportError(error, 'unavailable') ? 'partiesUnavailable' : 'roomFailed',
          }),
      )
    return () => {
      active = false
      lobby?.close()
    }
  }, [transport, store, attempt, reopened])
  const open = opening.status === 'open' ? opening.lobby : undefined
  useEffect(() => open?.onLost(() => setOpening({ status: 'failed', why: 'roomLost' })), [open])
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
  lobby: PartyLobby
  admin: string | null
}

interface Props {
  transport: PartyTransport
  /** Where this phone keeps the party it hosts, and the names it used, over reloads. */
  store: PartyStore
  /** The last match's setup, to pre-fill the game settings. */
  initial?: MatchSetup
  /** The party's lobby after a match; none to open a new party. */
  reopened?: Reopened
  onStart: (start: PartyStart) => void
  onLeave: () => void
}

/** The admin's phone before the match: the invite, the game settings and the players. */
export function HostLobby({ transport, store, initial, reopened, onStart, onLeave }: Props) {
  const { t } = useI18n()
  // After a reload, the admin as they were in the saved lobby.
  const [saved] = useState(() => savedLobby(store))
  const savedAdmin = saved ? adminOf(saved.players) : null
  const [admin] = useState(() => reopened?.admin ?? savedAdmin ?? store.names()[0] ?? t('host'))
  const [opening, retry] = useLobby(transport, store, admin, reopened?.lobby)
  const playing = reopened ? reopened.admin !== null : saved ? savedAdmin !== null : true
  // A sleeping host would drop every guest.
  useWakeLock(true)
  const game = useGameSettings(initial)
  useBack(onLeave)

  return (
    <main className="screen setup party">
      <header className="topbar">
        <button className="ghost" onClick={onLeave} aria-label={t('back')}>
          ←<span className="label"> {t('back')}</span>
        </button>
        <h1 className="topbar__info">
          <strong>{t('party')}</strong>
        </h1>
        <span />
      </header>

      {opening.status === 'opening' && (
        <p className="hint" role="status">
          {t('openingRoom')}
        </p>
      )}
      {opening.status === 'failed' && (
        <section className="card" role="alert">
          <p>{t(opening.why)}</p>
          {opening.why !== 'partiesUnavailable' && (
            <button className="draw-btn" onClick={retry}>
              {t('retry')}
            </button>
          )}
        </section>
      )}
      {opening.status === 'open' && (
        <OpenLobby lobby={opening.lobby} store={store} admin={admin} playing={playing} game={game} onStart={onStart} />
      )}
    </main>
  )
}

function OpenLobby({
  lobby,
  store,
  admin,
  playing,
  game,
  onStart,
}: {
  lobby: PartyLobby
  store: PartyStore
  admin: string
  playing: boolean
  game: GameSettings
  onStart: (start: PartyStart) => void
}) {
  const { t } = useI18n()
  const state = useSyncExternalStore(lobby.subscribe, lobby.getState)
  const sides = useSides(state.players.map((p) => p.name))
  const [cannotStart, setCannotStart] = useState(false)
  // The player list locks: the match takes the lobby's link and guests over.
  const start = () => {
    let setup: MatchSetup
    try {
      setup = game.start(sides.request())
    } catch {
      return setCannotStart(true)
    }
    onStart({ setup, bindings: state.bindings, admin: adminOf(state.players), ...lobby.release() })
  }
  return (
    <>
      <Invite code={state.code} />
      <GameSettingsCards settings={game} pickerOpen={false} />
      <Players lobby={lobby} state={state} admin={admin} playing={playing} sides={sides} onName={store.rememberName} />
      {sides.sideCount >= 2 && sides.canStart && (
        <section className="card">
          <div className="card__row">
            <h2>{t('whoStarts')}</h2>
            <button className="draw-btn" onClick={sides.draw}>
              🎲 {t('drawStarter')}
            </button>
          </div>
          <p className="hint" aria-live="polite">
            {t('startsFirst', { name: sides.starterName })}
          </p>
        </section>
      )}
      {cannotStart && (
        <p className="hint" role="alert">
          {t('cannotStart')}
        </p>
      )}
      <button className="cta" onClick={start} disabled={state.players.length === 0 || !sides.canStart}>
        {t('startMatch')}
      </button>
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
      <output className="room-code" aria-label={t('roomCode')}>
        {code}
      </output>
      <p className="hint">{t('inviteHint')}</p>
      <button className="draw-btn" onClick={share}>
        {t('shareLink')}
      </button>
      {copied && (
        <p className="hint" role="status">
          {t('linkCopied')}
        </p>
      )}
    </section>
  )
}

/**
 * The lobby's sides: team play, each player's team, and the starter. Teams
 * are kept by name: guests come and go and the order changes, while a player
 * keeps their team.
 */
function useSides(names: string[]) {
  const [teamPlay, setTeamPlay] = useState(false)
  const [byName, setByName] = useState<Record<string, number>>({})
  const [starter, setStarter] = useState(0)
  const teamCount = Math.min(MAX_TEAMS, names.length)
  const teams = names.map((name, i) => Math.min(byName[name] ?? defaultTeam(i), Math.max(teamCount - 1, 0)))
  const {
    teamMode,
    sides,
    starter: startingSide,
    canStart,
  } = pickSides({ playerCount: names.length, teamPlay, teams, starter })
  const sideCount = sides.length
  return {
    teamPlay,
    setTeamPlay,
    teamMode,
    teams,
    cycle: (player: number) => {
      const name = names[player]
      if (name !== undefined) setByName((prev) => ({ ...prev, [name]: nextTeam(teams[player]!, teamCount) }))
    },
    canStart,
    sideCount,
    starterName: sideNames({ names, teams: sides })[startingSide] ?? '',
    draw: () => setStarter(drawStarter(sideCount)),
    /** The players part of the match request, for the admin to start the match with (see useGameSettings().start). */
    request: () => ({ names, teams: teamMode ? teams : undefined, starter: startingSide }),
  }
}

type Sides = ReturnType<typeof useSides>

interface PlayersProps {
  lobby: PartyLobby
  state: HostLobbyState
  admin: string
  playing: boolean
  sides: Sides
  /** The admin settled on their name: the phone remembers it. */
  onName: (name: string) => void
}

function Players({ lobby, state, admin, playing: wasPlaying, sides, onName }: PlayersProps) {
  const { t } = useI18n()
  const [playing, setPlaying] = useState(wasPlaying)
  const [name, setName] = useState(admin)
  const [refusal, setRefusal] = useState<AdminRefusal | null>(null)
  const [newPlayer, setNewPlayer] = useState('')
  const [newTaken, setNewTaken] = useState(false)
  const names = state.players.map((p) => p.name)
  const { teams, cycle, teamMode } = sides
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
  return (
    <section className="card">
      <h2>{t('players')}</h2>
      <Toggle label={t('imPlaying')} checked={playing} onChange={togglePlaying} />
      {playing && (
        <div className="names">
          <input
            value={name}
            maxLength={16}
            aria-label={t('yourName')}
            onChange={(e) => rename(e.target.value)}
            onBlur={() => onName(name)}
          />
        </div>
      )}
      {refusal && (
        <p className="hint" role="alert">
          {t(refusal === 'nameTaken' ? 'nameTaken' : 'adminPartyFull')}
        </p>
      )}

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
            onLink={(to) => lobby.linkGuest(i, names.indexOf(to))}
            onTeam={() => cycle(i)}
          />
        ))}
      </ul>

      {full ? (
        <p className="hint">{t('partyFull')}</p>
      ) : (
        <div className="names">
          <div className="name-row">
            <input
              value={newPlayer}
              maxLength={16}
              aria-label={t('newPlayer')}
              placeholder={t('newPlayer')}
              onChange={(e) => (setNewPlayer(e.target.value), setNewTaken(false))}
              onKeyDown={(e) => e.key === 'Enter' && add()}
            />
            <button className="draw-btn" onClick={add} disabled={newPlayer.trim() === ''}>
              {t('add')}
            </button>
          </div>
        </div>
      )}
      {newTaken && (
        <p className="hint" role="alert">
          {t('nameTaken')}
        </p>
      )}
      {names.length >= 2 && <Toggle label={t('teams')} checked={sides.teamPlay} onChange={sides.setTeamPlay} />}
      {teamMode && !sides.canStart && <p className="hint">{t('needTwoTeams')}</p>}
    </section>
  )
}

interface RowProps {
  player: PartyPlayer
  index: number
  count: number
  team: number | undefined
  /** The players with no phone yet, a guest can be linked to. */
  free: string[]
  onMove: (to: number) => void
  onRemove: () => void
  onLink: (to: string) => void
  onTeam: () => void
}

function PlayerRow({ player, index, count, team, free, onMove, onRemove, onLink, onTeam }: RowProps) {
  const { t } = useI18n()
  return (
    <li className="lobby-player">
      <span className="lobby-player__name">
        <strong>{player.name}</strong>
        <small className={`lobby-player__status${player.online ? ' is-online' : ''}`}>{t(playerStatus(player))}</small>
      </span>
      {team !== undefined && (
        <button
          className={`team-badge team-${team}`}
          onClick={onTeam}
          aria-label={`${player.name}, ${t('team')} ${team + 1}. ${t('changeTeam')}`}
        >
          T{team + 1}
        </button>
      )}
      {player.device === 'guest' && free.length > 0 && (
        <select
          aria-label={t('linkTo', { name: player.name })}
          value=""
          onChange={(e) => e.target.value && onLink(e.target.value)}
        >
          <option value="">{t('linkPlaceholder')}</option>
          {free.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </select>
      )}
      <span className="lobby-player__actions">
        <button
          className="ghost"
          onClick={() => onMove(index - 1)}
          disabled={index === 0}
          aria-label={t('moveUp', { name: player.name })}
        >
          ↑
        </button>
        <button
          className="ghost"
          onClick={() => onMove(index + 1)}
          disabled={index === count - 1}
          aria-label={t('moveDown', { name: player.name })}
        >
          ↓
        </button>
        {player.device !== 'host' && (
          <button className="ghost" onClick={onRemove} aria-label={t('remove', { name: player.name })}>
            ✕
          </button>
        )}
      </span>
    </li>
  )
}
