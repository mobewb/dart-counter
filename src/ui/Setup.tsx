import { useEffect, useRef, useState } from 'react'
import { MAX_TEAMS, startMatch } from '../application/match-setup'
import { modules, type GameModeId, type MatchSetup, type Sides } from '../application/modes'
import type { Settings } from '../infrastructure/preferences'
import { useCelebrate, useTaps } from './celebrate'
import { useI18n } from './i18n'
import { Logo } from './Logo'
import { ModePicker } from './ModePicker'
import { registry } from './registry'
import { SegControl } from './SegControl'

interface Props {
  initial?: MatchSetup
  onStart: (setup: MatchSetup) => void
  onHistory: () => void
  settings: Settings
  onSettings: (settings: Settings) => void
}

const SCORES = [301, 501, 701]

/** Default team for a new player: alternate between team 1 and team 2. */
const defaultTeam = (player: number) => player % 2

/** One team number per player, from the teams of a previous setup. */
function assignmentOf(teams: Sides | undefined, count: number): number[] {
  return Array.from({ length: count }, (_, player) => {
    const team = teams?.findIndex((members) => members.includes(player)) ?? -1
    return team >= 0 ? team : defaultTeam(player)
  })
}

interface StepperProps {
  /** The setting's name for screen readers, e.g. "Players". */
  label: string
  value: number
  min: number
  max: number
  step?: number
  format?: (v: number) => string
  onChange: (v: number) => void
}

function Stepper({ label, value, min, max, step = 1, format = String, onChange }: StepperProps) {
  const { t } = useI18n()
  return (
    <div className="stepper" role="group" aria-label={label}>
      <button onClick={() => onChange(Math.max(min, value - step))} disabled={value <= min} aria-label={`${label}, ${t('decrease')}`}>−</button>
      <output aria-live="polite">{format(value)}</output>
      <button onClick={() => onChange(Math.min(max, value + step))} disabled={value >= max} aria-label={`${label}, ${t('increase')}`}>+</button>
    </div>
  )
}

const DEFAULT_MAX_ROUNDS = 20

/** The setup's two forms, shown one after the other. */
type Step = 'game' | 'players'

const KONAMI = ['ArrowUp', 'ArrowUp', 'ArrowDown', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ArrowLeft', 'ArrowRight', 'b', 'a']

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

function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="toggle">
      <span>{label}</span>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <i />
    </label>
  )
}

export function Setup({ initial, onStart, onHistory, settings, onSettings }: Props) {
  const { t, lang, setLang } = useI18n()
  const x01 = initial?.mode === 'x01' ? initial.config : undefined
  const killer = initial?.mode === 'killer' ? initial.config : undefined
  const [kind, setKind] = useState<GameModeId>(initial?.mode ?? 'x01')
  const [startScore, setStartScore] = useState(x01?.startScore ?? 501)
  const [doubleIn, setDoubleIn] = useState(x01?.doubleIn ?? false)
  const [doubleOut, setDoubleOut] = useState(x01?.doubleOut ?? true)
  const [legs, setLegs] = useState(x01?.legsToWinSet ?? 3)
  const [sets, setSets] = useState(x01?.setsToWinMatch ?? 1)
  const [lives, setLives] = useState(killer?.lives ?? 3)
  // 0 is no limit. Restored from the last match, where only X01 used to have one; 20 on a first visit.
  const [maxRounds, setMaxRounds] = useState(initial?.config.maxRounds ?? (initial && !x01 ? 0 : DEFAULT_MAX_ROUNDS))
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

  const resize = (count: number) => {
    setNames((prev) => Array.from({ length: count }, (_, i) => prev[i] ?? ''))
    setTeams((prev) => Array.from({ length: count }, (_, i) => prev[i] ?? defaultTeam(i)))
  }
  const teamCount = Math.min(MAX_TEAMS, names.length)
  const cycleTeam = (player: number) =>
    setTeams((prev) => prev.map((team, i) => (i === player ? (team + 1) % teamCount : team)))

  const teamMode = teamPlay && names.length >= 2
  const usedTeams = [...new Set(teams)].sort((a, b) => a - b)
  const enoughSides = (teamMode ? usedTeams.length : names.length) >= modules[kind].minSides
  const canStart = (!teamMode || usedTeams.length >= 2) && enoughSides
  const displayName = (i: number) => names[i]!.trim() || `${t('player')} ${i + 1}`

  // Who can throw first: one per player, or one per team. Side order matches the domain's.
  const sideCount = teamMode ? usedTeams.length : names.length
  const sideName = (side: number) =>
    teamMode
      ? teams.flatMap((n, p) => (n === usedTeams[side] ? [displayName(p)] : [])).join(' & ')
      : displayName(side)
  // The drawn side, falling back to the first side whenever the roster shrank below it.
  // Derived so the render is always in range; the effect then resets the stored draw.
  const startingSide = starter < sideCount ? starter : 0
  useEffect(() => {
    if (starter >= sideCount) setStarter(0)
  }, [starter, sideCount])

  const { hint, limitHint } = registry[kind]

  const { findEgg, confetti } = useCelebrate()
  const drawStarter = () => setStarter(Math.floor(Math.random() * sideCount))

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
    const finalNames = names.map((_, i) => displayName(i))
    const rules = { startScore, doubleIn, doubleOut, legsToWinSet: legs, setsToWinMatch: sets }
    const common = { names: finalNames, teams: teamMode ? teams : undefined, starter: startingSide, maxRounds }
    onStart(startMatch(
      kind === 'x01' ? { mode: kind, options: rules, ...common }
        : kind === 'killer' ? { mode: kind, options: { lives }, ...common }
          : { mode: kind, options: {}, ...common },
    ))
  }

  if (step === 'players') {
    return (
      <main className="screen setup">
        <header className="topbar">
          <button className="ghost" onClick={() => goTo('game')} aria-label={t('back')}>←<span className="label"> {t('back')}</span></button>
          <h1 ref={heading} tabIndex={-1} className="topbar__info"><strong>{t(registry[kind].label)}</strong>{kind === 'x01' && <span>{startScore}</span>}</h1>
          <span />
        </header>

        <section className="card">
          <div className="card__row">
            <h2>{t('players')}</h2>
            <Stepper label={t('players')} value={names.length} min={1} max={8} onChange={resize} />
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
                  <button className={`team-badge team-${teams[i]}`} onClick={() => cycleTeam(i)} aria-label={`${displayName(i)}, ${t('team')} ${teams[i]! + 1}. ${t('changeTeam')}`}>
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
              {usedTeams.map((team) => (
                <p key={team}>
                  <span className={`team-badge team-${team}`}>T{team + 1}</span>
                  {teams.flatMap((n, i) => (n === team ? [displayName(i)] : [])).join(' & ')}
                </p>
              ))}
              <p className="hint">{canStart ? t('teamsHint') : t('needTwoTeams')}</p>
            </div>
          )}
        </section>

        {sideCount >= 2 && canStart && (
          <section className="card">
            <div className="card__row">
              <h2>{t('whoStarts')}</h2>
              <button className="draw-btn" onClick={drawStarter}>🎲 {t('drawStarter')}</button>
            </div>
            <p className="hint" aria-live="polite">{t('startsFirst').replace('{name}', sideName(startingSide))}</p>
          </section>
        )}

        <button className="cta" onClick={start} disabled={!canStart}>{t('start')}</button>
      </main>
    )
  }

  return (
    <main className="screen setup">
      <header className="hero">
        <button className="history-link" onClick={onHistory}>{t('history')}</button>
        {/* Shows the language in use; tapping switches to the other one. */}
        <button className="lang" onClick={() => setLang(lang === 'fr' ? 'en' : 'fr')} aria-label={t('switchLanguage')}>{lang === 'fr' ? 'FR' : 'EN'}</button>
        {/* Not a control: tapping it is an easter egg. */}
        <span className="hero__mark" onClick={spinLogo}>
          <Logo className={`hero__logo${spinning ? ' is-spinning' : ''}`} onAnimationEnd={() => setSpinning(false)} />
          {ghost && <span className="hero__ghost" aria-hidden="true">👻</span>}
        </span>
        <h1 ref={heading} tabIndex={-1}>Dart<span>Counter</span></h1>
        <p>{t(night ? 'nightTagline' : 'tagline')}</p>
      </header>

      <section className="card">
        <h2>{t('game')}</h2>
        <ModePicker value={kind} onChange={setKind} defaultOpen={!initial && !modeSettled} />
        {hint && <p className="hint">{t(hint)}</p>}
      </section>

      {kind === 'x01' && (
        <section className="card">
          <h2>{t('startScore')}</h2>
          <SegControl label={t('startScore')} options={SCORES.map((s) => ({ value: s, label: String(s) }))} value={startScore} onChange={setStartScore} />
        </section>
      )}

      {kind === 'x01' && (
        <section className="card">
          <h2>{t('rules')}</h2>
          <Toggle label={t('doubleIn')} checked={doubleIn} onChange={setDoubleIn} />
          <Toggle label={t('doubleOut')} checked={doubleOut} onChange={setDoubleOut} />
          <div className="card__row">
            <span>{t('legsToWin')}</span>
            <Stepper label={t('legsToWin')} value={legs} min={1} max={11} onChange={setLegs} />
          </div>
          <div className="card__row">
            <span>{t('setsToWin')}</span>
            <Stepper label={t('setsToWin')} value={sets} min={1} max={7} onChange={setSets} />
          </div>
        </section>
      )}

      {kind === 'killer' && (
        <section className="card">
          <h2>{t('rules')}</h2>
          <div className="card__row">
            <span>{t('lives')}</span>
            <Stepper label={t('lives')} value={lives} min={1} max={5} onChange={setLives} />
          </div>
        </section>
      )}

      <section className="card">
        <div className="card__row">
          <h2>{t('maxRounds')}</h2>
          <Stepper label={t('maxRounds')} value={maxRounds} min={0} max={50} step={5} format={(v) => (v === 0 ? t('off') : String(v))} onChange={setMaxRounds} />
        </div>
        {maxRounds > 0 && <p className="hint">{t(limitHint)}</p>}
      </section>

      <section className="card">
        <h2>{t('sound')}</h2>
        <Toggle label={t('callerVoice')} checked={settings.caller} onChange={(caller) => onSettings({ ...settings, caller })} />
        <Toggle label={t('vibration')} checked={settings.haptics} onChange={(haptics) => onSettings({ ...settings, haptics })} />
      </section>

      <button className="cta" onClick={() => goTo('players')}>{t('nextPlayers')} →</button>
    </main>
  )
}
