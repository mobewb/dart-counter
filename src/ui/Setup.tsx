import { useEffect, useRef, useState } from 'react'
import {
  defaultTeam,
  drawStarter as drawSide,
  MAX_PLAYERS,
  MAX_TEAMS,
  nextTeam,
  pickSides,
  sideNames,
} from '../application/match-setup'
import { modules, type MatchSetup, type Sides } from '../application/modes'
import type { Settings } from '../infrastructure/preferences'
import { useBack } from './back'
import { useCelebrate, useTaps } from './celebrate'
import { useI18n } from './i18n'
import { Logo } from './Logo'
import { registry } from './registry'
import { GameSettingsCards, Stepper, Toggle, useGameSettings } from './setup-controls'

interface Props {
  initial?: MatchSetup
  onStart: (setup: MatchSetup) => void
  onHistory: () => void
  settings: Settings
  onSettings: (settings: Settings) => void
  /** Opens the host lobby of a new party. */
  onHostParty: () => void
  /** Opens the join screen, to type a room code. */
  onJoinParty: () => void
}

/** One team number per player, from the teams of a previous setup. */
function assignmentOf(teams: Sides | undefined, count: number): number[] {
  return Array.from({ length: count }, (_, player) => {
    const team = teams?.findIndex((members) => members.includes(player)) ?? -1
    return team >= 0 ? team : defaultTeam(player)
  })
}

/** The setup's two forms, shown one after the other. */
type Step = 'game' | 'players'

const KONAMI = [
  'ArrowUp',
  'ArrowUp',
  'ArrowDown',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'ArrowLeft',
  'ArrowRight',
  'b',
  'a',
]

/** Calls `onCode` when the Konami code is typed. */
function useKonami(onCode: () => void) {
  const typed = useRef<string[]>([])
  const latest = useRef(onCode)
  latest.current = onCode
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      typed.current = [...typed.current, e.key.length === 1 ? e.key.toLowerCase() : e.key].slice(-KONAMI.length)
      if (typed.current.join() === KONAMI.join()) {
        typed.current = []
        latest.current()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
}

/** A player named after the app's first mascot. */
const isGhost = (name: string) => /^(ghost|boo|fant[oô]me)$/i.test(name.trim())

/** Between midnight and 5 am, when only darts players are still up. */
const lateNight = () => new Date().getHours() < 5

export function Setup({ initial, onStart, onHistory, settings, onSettings, onHostParty, onJoinParty }: Props) {
  const { t, lang, setLang } = useI18n()
  const game = useGameSettings(initial)
  const { kind, startScore } = game
  const [names, setNames] = useState(initial?.names ?? ['', ''])
  const [teamPlay, setTeamPlay] = useState(Boolean(initial?.teams))
  const [teams, setTeams] = useState(() => assignmentOf(initial?.teams, names.length))
  // The side drawn to throw first, as a side index; 0 (the first side) by default.
  const [starter, setStarter] = useState(0)
  // The setup is two short forms in sequence: the game and its settings, then the players.
  const [step, setStep] = useState<Step>('game')
  // Once the players step is reached, the mode is settled: coming back shows it folded.
  const [modeSettled, setModeSettled] = useState(false)
  // The tapped Next or Back button goes away with its step, so focus moves to the new step's heading.
  const heading = useRef<HTMLHeadingElement>(null)
  const moved = useRef(false)
  useEffect(() => {
    if (!moved.current) return
    moved.current = false
    heading.current?.focus()
  }, [step])
  const goTo = (next: Step) => {
    if (next === 'players') setModeSettled(true)
    moved.current = true
    setStep(next)
    window.scrollTo(0, 0)
  }
  // The game step is the app's first screen: Back leaves the app from there.
  useBack(step === 'players' ? () => goTo('game') : null)

  const resize = (count: number) => {
    setNames((prev) => Array.from({ length: count }, (_, i) => prev[i] ?? ''))
    setTeams((prev) => Array.from({ length: count }, (_, i) => prev[i] ?? defaultTeam(i)))
  }
  const teamCount = Math.min(MAX_TEAMS, names.length)
  const cycleTeam = (player: number) =>
    setTeams((prev) => prev.map((team, i) => (i === player ? nextTeam(team, teamCount) : team)))

  // Who can throw first: one per player, or one per team. Side order matches the domain's.
  // The drawn side falls back to the first side whenever the players shrank below it;
  // derived so the render is always in range, the effect then resets the stored draw.
  const {
    teamMode,
    sides,
    starter: startingSide,
    canStart: twoTeams,
  } = pickSides({ playerCount: names.length, teamPlay, teams, starter })
  const sideCount = sides.length
  const enoughSides = sideCount >= modules[kind].minSides
  const canStart = twoTeams && enoughSides
  const displayName = (i: number) => names[i]!.trim() || `${t('player')} ${i + 1}`
  const sideName = (side: number) => sideNames({ names: names.map((_, i) => displayName(i)), teams: sides })[side] ?? ''
  useEffect(() => {
    if (starter >= sideCount) setStarter(0)
  }, [starter, sideCount])

  const { findEgg, confetti } = useCelebrate()
  const drawStarter = () => setStarter(drawSide(sideCount))

  // Easter eggs.
  const [spinning, setSpinning] = useState(false)
  const spinLogo = useTaps(7, () => {
    setSpinning(true)
    confetti()
    findEgg('logo')
  })
  useKonami(() => {
    document.documentElement.classList.toggle('disco')
    findEgg('konami')
  })
  const ghost = names.some(isGhost)
  useEffect(() => void (ghost && findEgg('ghost')), [ghost, findEgg])
  const [night] = useState(lateNight)
  useEffect(() => void (night && findEgg('night')), [night, findEgg])

  const start = () => {
    onStart(
      game.start({
        names: names.map((_, i) => displayName(i)),
        teams: teamMode ? teams : undefined,
        starter: startingSide,
      }),
    )
  }

  if (step === 'players') {
    return (
      <main className="screen setup">
        <header className="topbar">
          <button className="ghost" onClick={() => goTo('game')} aria-label={t('back')}>
            ←<span className="label"> {t('back')}</span>
          </button>
          <h1 ref={heading} tabIndex={-1} className="topbar__info">
            <strong>{t(registry[kind].label)}</strong>
            {kind === 'x01' && <span>{startScore}</span>}
          </h1>
          <span />
        </header>

        <section className="card">
          <div className="card__row">
            <h2>{t('players')}</h2>
            <Stepper label={t('players')} value={names.length} min={1} max={MAX_PLAYERS} onChange={resize} />
          </div>
          <div className="names">
            {names.map((name, i) => (
              <div key={i} className="name-row">
                <input
                  value={name}
                  maxLength={16}
                  aria-label={`${t('playerName')} ${i + 1}`}
                  placeholder={`${t('player')} ${i + 1}`}
                  onChange={(e) => setNames((prev) => prev.map((n, j) => (j === i ? e.target.value : n)))}
                />
                {teamMode && (
                  <button
                    className={`team-badge team-${teams[i]}`}
                    onClick={() => cycleTeam(i)}
                    aria-label={`${displayName(i)}, ${t('team')} ${teams[i]! + 1}. ${t('changeTeam')}`}
                  >
                    T{teams[i]! + 1}
                  </button>
                )}
              </div>
            ))}
          </div>
          {!enoughSides && !teamMode && <p className="hint">{t('needTwoPlayers')}</p>}
          {names.length >= 2 && <Toggle label={t('teams')} checked={teamPlay} onChange={setTeamPlay} />}
          {teamMode && (
            <div className="team-summary">
              {sides.map((members, side) => {
                const team = teams[members[0]!]!
                return (
                  <p key={team}>
                    <span className={`team-badge team-${team}`}>T{team + 1}</span>
                    {sideName(side)}
                  </p>
                )
              })}
              <p className="hint">{canStart ? t('teamsHint') : t('needTwoTeams')}</p>
            </div>
          )}
        </section>

        {sideCount >= 2 && canStart && (
          <section className="card">
            <div className="card__row">
              <h2>{t('whoStarts')}</h2>
              <button className="draw-btn" onClick={drawStarter}>
                🎲 {t('drawStarter')}
              </button>
            </div>
            <p className="hint" aria-live="polite">
              {t('startsFirst', { name: sideName(startingSide) })}
            </p>
          </section>
        )}

        <button className="cta" onClick={start} disabled={!canStart}>
          {t('start')}
        </button>
      </main>
    )
  }

  return (
    <main className="screen setup">
      <header className="hero">
        <button className="history-link" onClick={onHistory}>
          {t('history')}
        </button>
        {/* Shows the language in use; tapping switches to the other one. */}
        <button className="lang" onClick={() => setLang(lang === 'fr' ? 'en' : 'fr')} aria-label={t('switchLanguage')}>
          {lang === 'fr' ? 'FR' : 'EN'}
        </button>
        {/* Not a control: tapping it is an easter egg. */}
        <span className="hero__mark" onClick={spinLogo}>
          <Logo className={`hero__logo${spinning ? ' is-spinning' : ''}`} onAnimationEnd={() => setSpinning(false)} />
          {ghost && (
            <span className="hero__ghost" aria-hidden="true">
              👻
            </span>
          )}
        </span>
        <h1 ref={heading} tabIndex={-1}>
          Dart<span>Counter</span>
        </h1>
        <p>{t(night ? 'nightTagline' : 'tagline')}</p>
      </header>

      <GameSettingsCards settings={game} pickerOpen={!initial && !modeSettled} />

      <section className="card">
        <h2>{t('sound')}</h2>
        <Toggle
          label={t('callerVoice')}
          checked={settings.caller}
          onChange={(caller) => onSettings({ ...settings, caller })}
        />
        <Toggle
          label={t('vibration')}
          checked={settings.haptics}
          onChange={(haptics) => onSettings({ ...settings, haptics })}
        />
      </section>

      <section className="card">
        <h2>{t('party')}</h2>
        <p className="hint">{t('partyHint')}</p>
        <div className="party-entries">
          <button className="draw-btn" onClick={onHostParty}>
            {t('hostParty')}
          </button>
          <button className="draw-btn" onClick={onJoinParty}>
            {t('joinParty')}
          </button>
        </div>
      </section>

      <button className="cta" onClick={() => goTo('players')}>
        {t('nextPlayers')} →
      </button>
    </main>
  )
}
