import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { guestParty, type GuestParty, type GuestPartyState } from '../../application/party/guest'
import { leaveJoinedParty, rememberJoinedParty, rejoinName } from '../../application/party/joining'
import { readRoomCode } from '../../application/party/room-code'
import { isTransportError, type PartyTransport } from '../../application/party/transport'
import type { MatchRepository } from '../../application/match-repository'
import type { PartyStore } from '../../application/party/party-store'
import { useBack } from '../back'
import { useI18n } from '../i18n'
import { GuestMatchScreen } from './PartyMatch'

interface Props {
  transport: PartyTransport
  /** This phone's history, where a player's phone keeps the finished match. */
  repository: MatchRepository
  /** Where this phone keeps its player token, the names it used and the party it is in, over reloads. */
  store: PartyStore
  /** The room code of the invite link opened; null to type one. */
  code: string | null
  /** Connected to the room `code`: a typed code goes into the address bar, for a reload to join again. */
  onJoined: (code: string) => void
  onLeave: () => void
}

type Connection =
  | { status: 'form' }
  | { status: 'connecting' }
  /** Why it could not join: the room is full, this build has no parties, or the room could not be reached. */
  | { status: 'failed'; why: 'roomFull' | 'partiesUnavailable' | 'unreachable' }
  | { status: 'connected'; guest: GuestParty }

const failureOf = (error: unknown) =>
  isTransportError(error, 'roomFull')
    ? 'roomFull'
    : isTransportError(error, 'unavailable')
      ? 'partiesUnavailable'
      : 'unreachable'

/**
 * A guest's phone: asks for the room code (unless the invite link gave it)
 * and a name, then follows the lobby. Back on the party it was in (a reload,
 * the link opened again), it joins again straight away.
 */
export function JoinParty({ transport, repository, store, code, onJoined, onLeave: leave }: Props) {
  const { t } = useI18n()
  const [typedCode, setTypedCode] = useState('')
  const [remembered] = useState(store.names)
  const [rejoin] = useState(() => rejoinName(store, code))
  const [name, setName] = useState(() => rejoin ?? remembered[0] ?? '')
  const onLeave = () => {
    leaveJoinedParty(store)
    leave()
  }
  const [badCode, setBadCode] = useState(false)
  const [connection, setConnection] = useState<Connection>({ status: 'form' })

  // The phone leaves the party with the screen.
  const guest = connection.status === 'connected' ? connection.guest : undefined
  useEffect(() => () => guest?.close(), [guest])

  const join = async (as = name.trim()) => {
    if (!as) return
    store.rememberName(as)
    if (guest) return guest.join(as)
    const room = code ?? readRoomCode(typedCode)
    if (!room) return setBadCode(true)
    setConnection({ status: 'connecting' })
    try {
      const link = await transport.join(room)
      // If the host goes away, the guest waits and joins again once it is back.
      const reconnect = () => transport.join(room)
      const joined = guestParty(link, { name: as, token: store.token(), repository, reconnect })
      rememberJoinedParty(joined, store, { code: room, name: as })
      setConnection({ status: 'connected', guest: joined })
      onJoined(room)
    } catch (error) {
      setConnection({ status: 'failed', why: failureOf(error) })
    }
  }

  // Once, even when React runs the effect twice: the party this phone was in.
  const rejoined = useRef(false)
  useEffect(() => {
    if (!rejoin || rejoined.current) return
    rejoined.current = true
    void join(rejoin)
  }, [])

  if (guest)
    return (
      <Following
        guest={guest}
        repository={repository}
        store={store}
        name={name}
        onName={setName}
        onJoin={() => join()}
        onLeave={onLeave}
      />
    )
  return (
    <Shell onLeave={onLeave}>
      <section className="card">
        {code ? (
          <>
            <h2>{t('roomCode')}</h2>
            <p className="room-code">{code}</p>
          </>
        ) : (
          <div className="names">
            <input
              value={typedCode}
              maxLength={9}
              autoCapitalize="characters"
              autoComplete="off"
              aria-label={t('roomCode')}
              placeholder={t('roomCode')}
              onChange={(e) => (setTypedCode(e.target.value), setBadCode(false))}
            />
          </div>
        )}
        {badCode && (
          <p className="hint" role="alert">
            {t('badCode')}
          </p>
        )}
        <NameForm name={name} remembered={remembered} onName={setName} />
        {connection.status === 'failed' && (
          <p className="hint" role="alert">
            {t(connection.why)}
          </p>
        )}
        <button className="cta" onClick={() => join()} disabled={connection.status === 'connecting' || !name.trim()}>
          {connection.status === 'connecting' ? t('joining') : t('join')}
        </button>
      </section>
    </Shell>
  )
}

/** The join screen's frame, up to the match. */
function Shell({ onLeave, children }: { onLeave: () => void; children: ReactNode }) {
  const { t } = useI18n()
  useBack(onLeave)
  return (
    <main className="screen setup party">
      <header className="topbar">
        <button className="ghost" onClick={onLeave} aria-label={t('back')}>
          ←<span className="label"> {t('back')}</span>
        </button>
        <h1 className="topbar__info">
          <strong>{t('joinParty')}</strong>
        </h1>
        <span />
      </header>
      {children}
    </main>
  )
}

function NameForm({
  name,
  remembered,
  onName,
}: {
  name: string
  remembered: string[]
  onName: (name: string) => void
}) {
  const { t } = useI18n()
  return (
    <>
      <div className="names">
        <input
          value={name}
          maxLength={16}
          aria-label={t('yourName')}
          placeholder={t('yourName')}
          onChange={(e) => onName(e.target.value)}
        />
      </div>
      {remembered.length > 0 && (
        <div className="party-entries" role="group" aria-label={t('rememberedNames')}>
          {remembered.map((known) => (
            <button key={known} className="draw-btn" onClick={() => onName(known)}>
              {known}
            </button>
          ))}
        </div>
      )}
    </>
  )
}

interface FollowingProps {
  guest: GuestParty
  repository: MatchRepository
  store: PartyStore
  name: string
  onName: (name: string) => void
  onJoin: () => void
  onLeave: () => void
}

/** The party as a guest sees it, once connected: the lobby, then the match. */
function Following({ guest, repository, store, name, onName, onJoin, onLeave }: FollowingProps) {
  const state = useSyncExternalStore(guest.subscribe, guest.getState)
  const { match } = state
  if ((state.status === 'joined' || state.status === 'waitingForHost') && match)
    return (
      <GuestMatchScreen
        guest={guest}
        repository={repository}
        store={store}
        state={{ ...state, match }}
        onLeave={onLeave}
      />
    )
  return (
    <Shell onLeave={onLeave}>
      <Lobby guest={guest} state={state} name={name} onName={onName} onJoin={onJoin} onLeave={onLeave} />
    </Shell>
  )
}

function Lobby({
  state,
  name,
  onName,
  onJoin,
  onLeave,
}: Omit<FollowingProps, 'repository' | 'store'> & { state: GuestPartyState }) {
  const { t } = useI18n()

  if (state.status === 'outdated') {
    return (
      <section className="card" role="alert">
        <p>{t('outdated')}</p>
        <button className="cta" onClick={() => location.reload()}>
          {t('reload')}
        </button>
      </section>
    )
  }
  if (state.status === 'removed' || state.status === 'ended') {
    // Removed mid-match, the player stays in it and the admin enters their darts; from the lobby, they are off the players.
    const removedHint = state.removedFrom === 'match' ? 'removedHint' : 'removedFromLobbyHint'
    const [title, hint] =
      state.status === 'removed' ? (['removed', removedHint] as const) : (['partyEnded', 'partyEndedHint'] as const)
    return (
      <section className="card" role="alert">
        <h2>{t(title)}</h2>
        <p className="hint">{t(hint)}</p>
        <button className="cta" onClick={onLeave}>
          {t('back')}
        </button>
      </section>
    )
  }
  if (state.status === 'disconnected') {
    return (
      <section className="card" role="alert">
        <p>{t('disconnected')}</p>
        <button className="cta" onClick={onLeave}>
          {t('back')}
        </button>
      </section>
    )
  }
  if (state.status === 'waitingForHost') {
    return (
      <section className="card">
        <p className="hint" role="status">
          {t('waitingForHost')}
        </p>
        <button className="ghost" onClick={onLeave}>
          {t('leaveParty')}
        </button>
      </section>
    )
  }
  if (state.status === 'joining') {
    if (!state.rejection)
      return (
        <p className="hint" role="status">
          {t('joining')}
        </p>
      )
    if (state.rejection === 'partyFull') {
      return (
        <section className="card" role="alert">
          <p>{t('partyFullJoin')}</p>
          <button className="cta" onClick={onLeave}>
            {t('back')}
          </button>
        </section>
      )
    }
    return (
      <section className="card">
        <NameForm name={name} remembered={[]} onName={onName} />
        <p className="hint" role="alert">
          {t('nameTaken')}
        </p>
        <button className="cta" onClick={onJoin} disabled={!name.trim()}>
          {t('join')}
        </button>
      </section>
    )
  }
  return (
    <section className="card">
      <h2>{t('players')}</h2>
      <p className="hint">{t('waitingStart')}</p>
      <ul className="lobby-players" aria-label={t('players')}>
        {state.players.map((player, i) => (
          <li key={player.name} className="lobby-player">
            <span className="lobby-player__name">
              <strong>{player.name}</strong>
              {i === state.you && <small className="lobby-player__status is-online">({t('you')})</small>}
            </span>
          </li>
        ))}
      </ul>
      <button className="ghost" onClick={onLeave}>
        {t('leaveParty')}
      </button>
    </section>
  )
}
