import { useState } from 'react'
import { startMatch, type MatchRequest } from '../application/match-setup'
import type { GameModeId, MatchSetup } from '../application/modes'
import { useI18n } from './i18n'
import { ModePicker } from './ModePicker'
import { registry } from './registry'
import { SegControl } from './SegControl'

/** The controls of setup, shared by the single-device setup and the party lobby. */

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

export function Stepper({ label, value, min, max, step = 1, format = String, onChange }: StepperProps) {
  const { t } = useI18n()
  return (
    <div className="stepper" role="group" aria-label={label}>
      <button
        onClick={() => onChange(Math.max(min, value - step))}
        disabled={value <= min}
        aria-label={`${label}, ${t('decrease')}`}
      >
        −
      </button>
      <output aria-live="polite">{format(value)}</output>
      <button
        onClick={() => onChange(Math.min(max, value + step))}
        disabled={value >= max}
        aria-label={`${label}, ${t('increase')}`}
      >
        +
      </button>
    </div>
  )
}

export function Toggle({
  label,
  checked,
  onChange,
}: {
  label: string
  checked: boolean
  onChange: (v: boolean) => void
}) {
  return (
    <label className="toggle">
      <span>{label}</span>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <i />
    </label>
  )
}

const SCORES = [301, 501, 701]
const DEFAULT_MAX_ROUNDS = 20

/** The game and its settings, as chosen on setup's game step; pre-filled from the last match. */
export function useGameSettings(initial: MatchSetup | undefined) {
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

  /** Deals the match for these settings and players. */
  const start = (players: Pick<MatchRequest, 'names' | 'teams' | 'starter'>): MatchSetup => {
    const rules = { startScore, doubleIn, doubleOut, legsToWinSet: legs, setsToWinMatch: sets }
    const common = { ...players, maxRounds }
    return startMatch(
      kind === 'x01'
        ? { mode: kind, options: rules, ...common }
        : kind === 'killer'
          ? { mode: kind, options: { lives }, ...common }
          : { mode: kind, options: {}, ...common },
    )
  }

  return {
    kind,
    setKind,
    startScore,
    setStartScore,
    doubleIn,
    setDoubleIn,
    doubleOut,
    setDoubleOut,
    legs,
    setLegs,
    sets,
    setSets,
    lives,
    setLives,
    maxRounds,
    setMaxRounds,
    start,
  }
}

export type GameSettings = ReturnType<typeof useGameSettings>

/** The cards of setup's game step: the game mode, then its options. */
export function GameSettingsCards({ settings, pickerOpen }: { settings: GameSettings; pickerOpen: boolean }) {
  const { t } = useI18n()
  const { kind, startScore, doubleIn, doubleOut, legs, sets, lives, maxRounds } = settings
  const { hint, limitHint } = registry[kind]
  return (
    <>
      <section className="card">
        <h2>{t('game')}</h2>
        <ModePicker value={kind} onChange={settings.setKind} defaultOpen={pickerOpen} />
        {hint && <p className="hint">{t(hint)}</p>}
      </section>

      {kind === 'x01' && (
        <section className="card">
          <h2>{t('startScore')}</h2>
          <SegControl
            label={t('startScore')}
            options={SCORES.map((s) => ({ value: s, label: String(s) }))}
            value={startScore}
            onChange={settings.setStartScore}
          />
        </section>
      )}

      {kind === 'x01' && (
        <section className="card">
          <h2>{t('rules')}</h2>
          <Toggle label={t('doubleIn')} checked={doubleIn} onChange={settings.setDoubleIn} />
          <Toggle label={t('doubleOut')} checked={doubleOut} onChange={settings.setDoubleOut} />
          <div className="card__row">
            <span>{t('legsToWin')}</span>
            <Stepper label={t('legsToWin')} value={legs} min={1} max={11} onChange={settings.setLegs} />
          </div>
          <div className="card__row">
            <span>{t('setsToWin')}</span>
            <Stepper label={t('setsToWin')} value={sets} min={1} max={7} onChange={settings.setSets} />
          </div>
        </section>
      )}

      {kind === 'killer' && (
        <section className="card">
          <h2>{t('rules')}</h2>
          <div className="card__row">
            <span>{t('lives')}</span>
            <Stepper label={t('lives')} value={lives} min={1} max={5} onChange={settings.setLives} />
          </div>
        </section>
      )}

      <section className="card">
        <div className="card__row">
          <h2>{t('maxRounds')}</h2>
          <Stepper
            label={t('maxRounds')}
            value={maxRounds}
            min={0}
            max={50}
            step={5}
            format={(v) => (v === 0 ? t('off') : String(v))}
            onChange={settings.setMaxRounds}
          />
        </div>
        {maxRounds > 0 && <p className="hint">{t(limitHint)}</p>}
      </section>
    </>
  )
}
