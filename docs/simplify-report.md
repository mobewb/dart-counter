# Simplification review: findings left for later

A review of the whole codebase on 2026-12-01, by four separate review agents
(reuse, simplification, efficiency, altitude). This branch applies the
findings that keep behaviour as it is and that the tests cover:

- **Shared kernel:** `BOARD_DARTS`, `compareLexicographic` and `perThree`
  replace copies in the X01 checkout, the round limit, the winning darts and
  the X01 and Cricket modules. `checkout()` returns early above the highest
  finish (170 on double out, 180 on single out), so the caller no longer
  searches on 301 or 501.
- **i18n:** `t(key, vars)` fills placeholders, `LOCALE` maps a language to its
  locale and `targetLabel` names a target. These replace the local `fill`
  helpers, the three locale ternaries and the three target labels. The
  Cricket grid now reads the closed targets it already computed.
- **Party transport and lobby:** the frame handlers use `switch`/`if`
  statements instead of comma, ternary and `&&` expressions, and `waitFor`
  drops its `done` flag. `eslint/no-unused-expressions` fails the lint again.
- **Preferences and names:** settings, eggs and party names are read through
  `readJson`/`readStrings`. `sameName`, the remembered party names and the
  History keys use `playerKey`.
- **`usePast`:** one hook loads the history before a match. It replaces the
  two copies in `App` and `GuestMatchScreen`, and no longer calls setState
  inside the effect. A spectator's phone no longer loads a history it never
  shows.
- **`replayOf`:** each saved match is replayed once. The History screen and
  the "what did this match unlock" check used to replay the whole history
  several times.
- **Teams:** `defaultTeam`, `nextTeam` and `sideNames` are shared by Setup and
  the host lobby.

The findings below were **not** applied. Each has the reason.

## Left out: would change behaviour

| Finding | Where | Why it is not applied here |
| --- | --- | --- |
| Show a reloaded host's match before the party room reopens | `src/App.tsx:63-80` | Today the screen stays blank until the room reopens on the relay, which can take up to 10 s or more. The fix swaps the solo screen for the host screen mid-match, and darts entered in between must reach the host. That is a behaviour change that needs its own design and e2e coverage. |
| Remove Setup's effect that resets the drawn starter | `src/ui/Setup.tsx:124-126` | `pickSides` already falls back to side 0 when rendering, but without the effect a stored draw comes back when the sides grow again. That is a visible change, small as it is. |
| Derive the lobby's "I'm playing" toggle from the lobby state | `src/ui/party/HostLobby.tsx:94-99, 271-282` | A refused `nameTaken` keeps the toggle on today so the name can be edited; a derived toggle would switch it off. |
| Remount `TargetsStrip` per spin (`key={spin}`) instead of resetting its state in an effect | `src/ui/modes/cricket/TargetsStrip.tsx:35-49` | Remounting regenerates the reels and restarts their CSS animations. The roulette needs checking by eye, which unit tests do not do. |
| Keep a guest's `Match` when a snapshot brings no new dart | `src/application/party/guest.ts:161`, `host.ts:108-111` | This changes when the guest re-renders and touches the snapshot protocol. It needs party e2e runs. |
| Merge `lastVisit` (match.ts) and `visitsOf` (achievements.ts) | `src/application/match.ts:40`, `src/application/achievements.ts:60` | The two split visits differently: `visitsOf` also starts a new visit when the side changes. Merging them would change the caller's calls or the achievements in edge cases. |

## Left out: a redesign, not a cleanup

These are the altitude findings. Each moves knowledge into the `GameMode` /
`ModeModule` / `ModeView` contracts (ADR 003, ADR 006). Each deserves its own
issue and PR.

| Finding | Where | Proposed change |
| --- | --- | --- |
| Achievements switch on `setup.mode` and cast between modes, against ADR 006 | `src/application/achievements.ts:77-160` | An optional `achievements` hook on `ModeModule<K>`; the mode-neutral achievements stay generic. |
| Per-mode options are hard-coded in the shared setup (`kind === 'x01'`, `'killer'`, seven `useState`s) | `src/ui/setup-controls.tsx:68-165` | `defaultOptions`, `optionsOf(config)` and an `Options` component on `ModeView<K>`, with a single `options: OptionsOf<K>` state. That also covers the 8-`useState` `useGameSettings` finding (simplification #7). |
| `mode === 'x01'` start-score label written twice | `src/ui/History.tsx:194`, `src/ui/Setup.tsx:166` | `ModeView.variant?(config)`; goes with the row above. |
| Four separate "a dart was just thrown" detectors, two with suppressed `exhaustive-deps` | `src/ui/use-caller.ts`, `src/ui/GameScreen.tsx:73-86`, `src/ui/modes/cricket/view.tsx:24-31` | `Match` carries `change: 'opened' \| 'thrown' \| 'undone'`, set in `application/match.ts`, or one `useOnThrow` hook built on `useEffectEvent`. |
| `finishedAt` from `Date.now()` during render, while `saveProgress` stamps its own | `src/ui/GameScreen.tsx:156` | Fix `finishedAt` once in the application (returned by `saveProgress` or recorded on `Match`). Near 5 am the night-owl toast and the saved history can disagree today. |
| The UI imports infrastructure (`preferences`, eggs, language) directly while other ports are injected | `src/ui/celebrate.tsx`, `src/ui/i18n.tsx`, five files importing `Settings` | Move `Settings` into the application and inject a small preferences store read with `useSyncExternalStore`; this also removes the `eggsRef` mirror. |
| Shared `useSides` hook for Setup and the host lobby | `src/ui/Setup.tsx:103-130`, `src/ui/party/HostLobby.tsx:232-262` | The two keep teams differently (by index and by name), so one hook needs a design choice. The shared helpers are already applied on this branch. |
| Pure turn helpers for the five domain modes (`assertPlayable`, `afterDart`, `won`, `DARTS_PER_TURN`) | `src/domain/{clock,three21,cricket,killer}/*.ts`, `src/domain/x01/match.ts` | Fits ADR 002/006 as plain functions, but it touches every mode's rules. It is worth its own PR with the contract tests. |

## Left out: lower value at this app's scale

| Finding | Where | Why not now |
| --- | --- | --- |
| Two IndexedDB transactions per dart (`saveCurrent`, then a usually no-op `removeFinished`) | `src/application/match-persistence.ts:20-27` | Needs a new repository method over both stores. Writes are async and do not block the UI. |
| `resumeMatch` replays the log only to check it, then `useMatch` replays it again | `src/application/match-persistence.ts:35`, `src/ui/use-match.ts:8` | One extra replay at startup. Returning the `Match` changes the persistence API and its callers. |
| History loaded at the start of every match rather than at the win | `src/App.tsx` (now `usePast`) | Async, so it blocks nothing. Loading it lazily would delay the unlock toasts at the win. |
| Shared components for the back bar and the player name/status | `Setup.tsx:162`, `History.tsx:259`, `JoinParty.tsx:139`, `HostLobby.tsx:106`; `PartyMatch.tsx:91-96`, `HostLobby.tsx:388-392` | Markup only. Worth doing next time those screens change, with the e2e screenshots checked. |
| Remove `export` from types used only in their own file | e.g. `Route`, `Toast`, `SidesPick`, `Wire`, the domain `*Player` types, `RoundLimitRules` | Many appear in exported signatures and are part of a module's API; the rest are harmless. |
| Shared test dart builders (`s`/`d`/`t`/`miss`) and e2e keypad/mode helpers | about 20 `*.test.ts` files; `e2e/support/*.ts`, `e2e/party/*.spec.ts` | Test-only churn across many files. It is better as its own PR so it does not hide the production changes reviewed here. |

## Lint warnings still downgraded

`.oxlintrc.json` still sets these rules to `warn`. Most of them come back to
the redesigns above:

- `react/set-state-in-effect`, `react/refs`, `react/purity`,
  `react-hooks/exhaustive-deps`: the dart-thrown detectors, `finishedAt`, the
  preferences store, `TargetsStrip`.
- `vitest/require-to-throw-message`, `vitest/require-mock-type-parameters`,
  `vitest/no-conditional-expect`: test style. These can be fixed alongside the
  shared test builders.
