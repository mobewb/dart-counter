# Dart Counter — Features

A mobile-first dart scoring web app. Pick a game, enter the players, and tap the dartboard (or a keypad) to record each dart. All rules, scoring and stats are computed automatically.

## Table of contents

1. [Game modes](#1-game-modes)
2. [Match setup](#2-match-setup)
3. [X01 (301 / 501 / 701)](#3-x01-301--501--701)
4. [Cricket](#4-cricket)
5. [Crazy Cricket](#5-crazy-cricket)
6. [Around the Clock](#6-around-the-clock)
7. [Killer](#7-killer)
8. [321](#8-321)
9. [Dart input](#9-dart-input)
10. [In-game controls](#10-in-game-controls)
11. [End of game](#11-end-of-game)
12. [Achievements and easter eggs](#12-achievements-and-easter-eggs)
13. [Languages](#13-languages)
14. [Saved data](#14-saved-data)
15. [Mobile and display](#15-mobile-and-display)
16. [Party mode](#16-party-mode)
17. [Technical overview](#17-technical-overview)
18. [Build, test and deploy](#18-build-test-and-deploy)

---

## 1. Game modes

| Mode | Summary |
| --- | --- |
| **X01** | Count down from 301, 501 or 701 to exactly zero, with optional double-in / double-out, legs and sets. |
| **Cricket** | Close 20 → 15 and the bull with 3 marks each, and score points on numbers your opponents have not closed. |
| **Crazy Cricket** | Cricket with six random numbers plus the bull; numbers nobody hits are rerolled each round. |
| **Around the Clock** | Practice or race: hit 1 to 20 in order, then the bull. First to finish wins. |
| **Killer** | Party game: each player throws for a number, hits its double to become a killer, then takes lives off opponents' doubles. Last one standing wins. |
| **321** | Count up from 0 to exactly 321; going over bounces back, and landing on an opponent's score sends them back to 0. |

Every mode can be played solo (each player for themselves) or in **teams** — see [Team play](#team-play).

## 2. Match setup

- **Two steps** — setup is two short forms in sequence, so each fits on a phone screen. The first picks the game and its settings (start score, rules, max rounds, sound) and ends with *Next: players*. The second sets the players, teams and who starts, under a bar naming the game (and start score for X01) with a *Back* button to the first step; it ends with *Throw!*. Going back keeps everything entered, with the game selector folded to the picked mode. The *History* link and the language button are on the first step.
- **Game selector** — switch between X01, Cricket, Crazy Cricket, Around the Clock, Killer and 321; a short rules hint is shown for every mode but X01. The highlight slides to the picked mode. When the setup screen is pre-filled from a previous match, the selector is folded to the picked mode with a *Change* button; tapping a mode in the grid picks it and folds it again. On a first visit the grid is open.
- **Players** — 1 to 8 players, with a stepper to add or remove players.
- **Player names** — optional, up to 16 characters. Empty names default to "Player N" / "Joueur N".
- **X01 options**
  - Start score: 301, 501 or 701, with the same sliding highlight.
  - Double in (off by default).
  - Double out (on by default).
  - Legs to win a set: 1 to 11 (default 3).
  - Sets to win the match: 1 to 7 (default 1).
- **Max rounds** — every game mode: Off, or 5 to 50 in steps of 5 (default 20; a setup pre-filled from a match without a limit stays Off). A round is every side taking one turn. When the last round is over, the best-placed side wins: in X01 the leg goes to the lowest remaining score and the count restarts for the next leg; in Cricket and Crazy Cricket the most points, then the most marks; in Around the Clock the furthest target; in Killer the most lives left (the number draw doesn't count); in 321 the highest score. The setup shows how the picked mode is decided under the stepper. Tied sides play **sudden death**, one more round at a time (everyone throws, only the tied sides can win), until one leads alone. The game screen shows *Round 7 / 20*, then *Sudden death*; the caller announces both. A leg won at the limit is not a checkout in the stats.
- **Teams** — with 2 or more players, a *Teams* toggle splits them into teams (see [Team play](#team-play)).
- **Who starts** — with 2 or more sides, a *Draw* button picks the side that throws first at random (a player, or a team in team play), and names it. Works in every game mode; in X01 the leg starter then rotates on from the drawn side. Without a draw, the first side starts.
- **Settings memory** — the setup screen is pre-filled with the last match's mode, rules, names and teams, even after the app is closed.
- **Language toggle** — a button on the setup screen shows the language in use (FR or EN); tapping it switches to the other one.
- **Sound** — *Caller voice* and *Vibration* toggles, remembered on the device.

### Team play

Available in every game mode.

- **Teams** — 2 to 4 teams from up to 8 players; teams can be uneven (e.g. 2 against 1).
- **Assigning players** — turning *Teams* on alternates players between team 1 and team 2. Tap a player's colored badge (T1 → T2 → T3 → T4) to move them. The setup shows each team's line-up, and *Throw!* stays disabled until at least 2 teams have players.
- **Team names** — built from the members, e.g. "Ann & Cid".
- **Shared score** — a team plays as one side: one remaining score in X01 (with shared legs and sets), one set of marks and points in Cricket.
- **Turn order** — teams alternate, and members take turns within their team: Team 1 player A, Team 2 player A, Team 1 player B, Team 2 player B… Each player throws a full 3-dart turn; the rotation continues across legs. The game screen shows which player throws next.
- **Stats** — the winner screen shows each team's result, then each player's own 3-dart average (X01) or points (Cricket) and darts thrown. A busted turn counts its darts but no points for the player who threw it.

## 3. X01 (301 / 501 / 701)

### Scoring rules
- Each player starts at the chosen score; darts are subtracted from the remaining score.
- 3 darts per turn, then the turn passes to the next player.
- A leg is won by reaching exactly 0 (on a double when double-out is enabled).
- **Double in** — a player's score does not move until they hit a double; the "Needs a double to start" badge is shown meanwhile.
- **Bust** — going below 0, reaching 0 without a valid finish, or leaving 1 with double-out. The score and double-in status are restored to the start of the turn, the turn ends, and a "BUST" banner is shown. The darts thrown still count towards the player's average.
- **Bull** — the bull is worth 25 (outer) or 50 (inner, counts as a double); there is no triple bull.

### Legs and sets
- Win the configured number of legs to win a set, and the configured number of sets to win the match.
- The leg-starting player rotates after every leg, and a dot marks the current leg starter.
- Legs and sets counters are shown only when the match uses more than 1 leg or 1 set.

### Live information
- Remaining score for every player, with the active player highlighted (and scrolled into view on small screens).
- **3-dart average** per player (points per 3 darts; busted turns count their darts but not their points).
- The 3 dart slots of the current turn, showing each dart as `20`, `D16`, `T19`, `25`, `BULL` or a miss.
- **Checkout suggestions** — when the remaining score can be finished in one visit (170 or less with double out, 180 or less with single out) and the player is in, a recommended finish is shown, adapted to the number of darts left in the turn and to the double-out setting. It is a heuristic: fewest darts first, avoid bull setups, prefer the easiest finishing double (D20, D16, D8, …), and throw the highest-scoring setup dart first. The board and pad point to the dart to throw now (see [Aim highlight](#aim-highlight)).
- Match info in the top bar: start score, `DI`/`DO`/`SO` (double in / double out / straight out) and "First to N" when relevant.

## 4. Cricket

- **Targets**: 20, 19, 18, 17, 16, 15 and the bull.
- **Marks** — a single counts 1 mark, a double 2, a triple 3 (the bull counts 1 or 2). A number is *closed* at 3 marks. The marks are drawn as `／`, `✕` and `⊗`.
- **Scoring** — extra marks beyond the third on a number score its value in points, but only while at least one opponent has not closed it.
- **Dead numbers** — a number closed by every player is greyed out and labelled "Dead".
- **Win condition** — close every number while having at least as many points as every opponent.
- A scoreboard shows, per player, their points and their marks on each target, with the active player highlighted.
- Non-target numbers are faded on the dartboard and keypad so it is clear what counts.
- Works with 1 to 8 players.

## 5. Crazy Cricket

Same scoring and win condition as Cricket, with a random twist:

- **Random start** — six random numbers from 1 to 20 (sorted high to low) plus the bull.
- **Reroll** — after every full round (once all players have thrown), each number that nobody hit during that round is replaced by a fresh number from the remaining pool. The bull is never replaced. Marks on a replaced number are discarded; points are kept.
- **Roulette animation** — a slot-machine style reel spins for the opening numbers and for every reroll, with staggered landings, a "slam" effect and sparks. Input is disabled while the roulette is spinning.
- **Fresh deal on rematch** — "Rematch" deals a new set of random numbers.
- The animation is skipped when the device has *reduced motion* enabled.

## 6. Around the Clock

- **Targets** — 1, 2, 3 … 20, then the bull (outer or inner). A hit on the current target moves the player on: a single 1 number, a double 2 (skips 1), a triple 3 (skips 2). Skipping stops at the bull, which must be hit itself. Any other dart is a miss.
- **Older matches** — matches saved before skip ahead keep the old rule (one number per hit) when replayed from the history.
- **Win** — the first player (or team) to hit the bull wins straight away.
- **Guidance** — each player's card shows their next target in large type with a progress bar (e.g. 7 / 21). The turn shows an *Aim at* chip, and every other number is faded on the board and the pad.
- **Stats** — targets reached and hit rate (share of darts that hit the target; a skipping double or triple is one hit), on the winner screen and in the player records.
- Works solo, with up to 8 players, or in teams.

## 7. Killer

- **Players** — 2 to 8 players (or 2 to 4 teams); *Throw!* stays disabled with a single player.
- **Lives** — 1 to 5 per player (default 3), set on the setup screen.
- **Draw** — before play, each player throws one dart for their number, in order. Any single, double or triple of a free number 1–20 is theirs; a miss, the bull or a number already taken is thrown again. Draw darts are not counted in the stats. Free numbers are highlighted on the board and pad.
- **Becoming a killer** — hit the double of your own number once.
- **Taking lives** — a killer hitting an opponent's double takes 1 of their lives. Singles and triples do nothing.
- **Own double** — once you are a killer, hitting your own double costs you a life. A player who knocks themself out loses the rest of their turn.
- **Out** — a player with no lives left is out: greyed out, skipped, and their number no longer counts.
- **Win** — the last player (or team) standing wins straight away.
- **Guidance** — each card shows the player's number, their lives as dots and a *KILLER* badge once armed. The turn chip says what to aim at, and numbers that don't count are faded. While the thrower is a killer, each opponent's number gets a 💀 on its double ring on the board, and in the corner of its pad button.
- **Caller** — announces each number drawn, each new killer, each knockout and the winner.
- **Stats** — lives taken (the winner screen's headline) and knockouts, on the winner screen and in the player records.

## 8. 321

- **Count up** — every player starts at 0 and adds the score of each dart. The first to reach **exactly 321** wins straight away, with any dart.
- **Bounce** — a dart that goes over 321 counts the excess backwards: 300 + T20 = 360, 39 over, so the score drops to 282. Play goes on, and a "BOUNCE" banner is shown.
- **Knock-back** — landing exactly on an opponent's score sends that opponent back to 0 (all of them, if several share it), with a "KNOCKED BACK" banner. A miss never knocks anyone back.
- **Live information** — each card shows the score, a progress bar towards 321 and the points still to go.
- **Stats** — final score and darts thrown, and knock-backs, on the winner screen and in the player records. In team play, each player is credited the net change of the darts they threw.
- Works solo, with up to 8 players, or in teams.

## 9. Dart input

Two interchangeable input methods, switchable at any time during a game:

### Board
- Interactive SVG dartboard with the real number order, and the colored segments (red/green, black/cream).
- Tap the single, double or triple ring of any number, the outer bull (25) or the bull's eye (50).
- Radii are stylised (not to scale) so that doubles and triples are finger-sized.
- A dedicated **Miss** button below the board.

### Pad
- Multiplier tabs: Single / Double / Triple.
- Number buttons 1–20, a **25** (outer bull) and a **Bull** (bull's eye) button, which ignore the multiplier, and a Miss button.
- The multiplier resets to Single after each dart.
- Numbers that don't count are faded: non-targets in Cricket, all but the next target in Around the Clock, in Killer, taken numbers during the draw, then every number but the thrower's own (or, for a killer, the numbers still in play).

### Aim highlight
On both the board and the pad, the darts worth throwing now stand out, and everything else fades:
- **Winning darts** — every dart that would win the leg (X01) or the match right now, in any game mode: D20 on 40 with double out, T7 in 321 from 300, the bull at the end of Around the Clock. Nothing is shown when the side would win anyway by missing out its turn (a lead at the round limit).
- **Checkout dart** — in X01, when no single dart wins, the next dart of the checkout suggestion (T20 on 100, then D20).
- **Board** — the aimed beds are outlined in gold.
- **Pad** — an aimed number glows gold with the matching multiplier picked, and a gold dot marks a multiplier tab that holds an aimed dart.
- **Screen readers** — a status line reads the darts in words ("To win: Double 20", "Aim at Triple 20"), and the glowing buttons and dotted tabs say so too.

## 10. In-game controls

- **Undo** — removes the last dart, repeatedly and across turns, legs and sets (the whole game is rebuilt from the dart log). It can also be used from the winner screen to correct the last throw.
- **Quit** — returns to the setup screen. Once a dart has been thrown, a confirmation dialog asks first: *Quit this match?* with a reminder that the match will be lost and not added to the history.
  - *Keep playing* is the default choice (focused when the dialog opens), so a stray tap or Enter does not end the match.
  - *Quit* is shown in red as a destructive action.
  - Escape or a tap outside the dialog also keeps playing.
  - Before the first dart there is nothing to lose, so Quit leaves straight away.
- **Caller voice** (off by default) — a spoken darts caller in English or French: the visit score ("One hundred and eighty!"), "No score", "Bust", "Game shot!", "Game shot, and the match!", and what the next thrower requires when they are on a finish ("Ann, you require 81"). In Killer, each number drawn, new killer and knockout is announced ("Ann is a killer!", "Bob is out!"). In Cricket, Around the Clock and 321, the winner is announced. In every mode, when the turn passes, the caller names who throws next ("Bob, to throw"; in a team, the member up), unless they were just told what they require; a solo player is never named. Undo and resuming a match stay silent.
- **Vibration** (on by default, on phones that support it) — a light tick on each dart, a double buzz on a bust and a longer pattern on a win.
- **Screen wake lock** — in X01, the screen is kept on during the game (where the browser supports it).

## 11. End of game

A winner overlay shows:
- the winner's name (or team) and a trophy,
- stats for every player or team — the mode's headline figure and darts thrown: 3-dart average in X01, points in Cricket, targets reached in Around the Clock, lives taken in Killer, score in 321,
- in team play, each player's own stats as well,
- **match stats** for every player (in team play, under each player):
  - X01: first-9 average, highest visit, 180 / 140+ / 100+ counts, checkout rate (checkouts hit / darts thrown at a finishing double, with double-out), best leg in darts.
  - Cricket: marks per round (MPR) and total marks (scoring marks included).
  - Around the Clock: hit rate.
  - Killer: knockouts.
  - 321: knock-backs.
- three actions: **Undo** (reopen the game), **Rematch** (same settings, same players) and **New game** (back to setup).

## 12. Achievements and easter eggs

### Achievements
- **25 achievements** (*Succès* in French), earned by named players and matched by name like the player records. They are derived from the match history, so deleting a match or undoing the winning dart takes them back.
- **Career** — first match, first win, 10 and 50 matches, 3 wins in a row, every game mode played, a team win, an 8-player match.
- **Darts and visits, in any mode** — bull's eye, three in a bed, Shanghai (single, double and triple of one number), 180.
- **One mode** — X01: a checkout of 100 or more, a bull finish, a 501 nine-darter; Cricket: nine marks in a visit; Around the Clock: a win in 30 darts or fewer; Killer: 3 lives in one visit; 321: a knock-back.
- **Secrets** — six more, shown as *???* until earned (the 170 checkout, a finish on double 1, 20-5-1, three misses, 3 bounces in 321, a win between midnight and 5 am).
- **During play** — a visit that earns a highlight (180, Shanghai, nine marks, triple kill, three in a bed, 26, three misses) pops a toast with the thrower's name; the big ones and every win add confetti. Undo and resume stay quiet.
- **Winner screen** — lists what each player unlocked for the first time in this match. Unnamed players see what the match itself earned.
- **History → Achievements** — every named player's badges with their unlock date and a progress bar; then *All achievements*, always shown, with how to earn each one and who has (secrets stay hidden until someone earns them); then the easter eggs found on this device.

### Easter eggs
Five secrets hidden in the app, kept on the device (`localStorage`), each announced with a *Secret found!* toast the first time: tapping the logo, the Konami code on the setup screen (it toggles a colour-cycling accent), a player named after the old mascot, tapping the winner's trophy, and opening the app late at night.

Confetti is hidden when the device asks for reduced motion.

## 13. Languages

- English and French, with the language auto-detected from the browser (French if the browser language is French, English otherwise).
- Can be switched manually on the setup screen; the choice is remembered.
- All UI texts, hints and rule explanations are translated.

## 14. Saved data

Everything is stored on the device, in the browser; nothing is sent anywhere, except a party's match to the phones playing it (§16).

- **Resume after a refresh** — the match in progress is saved after every dart and undo. Reloading the page, closing the tab or restarting the phone brings back the exact same match, including the current turn and Crazy Cricket's numbers.
- **Match history** — every finished match is kept: players, game mode and rules, winner, per-player results and the full dart log. Undoing the winning dart takes the match out of the history again.
- **History screen** — opened from the *History* button on the setup screen, with two tabs:
  - *Players:* each player's wins / matches and career stats across all saved matches — X01 average, highest visit, 180s, checkout rate, best checkout, best leg, and cricket MPR. Players are matched by name, ignoring case.
  - *Matches:* every finished match, most recent first, with its date, game mode, sides and results, and the winner highlighted. A match can be deleted.
- **Leaving a match** — Quit or New game clears the saved match in progress. A quit match is not added to the history.
- **Preferences** — the language, the last setup, the sound settings and the easter eggs found are remembered.
- **Storage** — IndexedDB for matches, `localStorage` for preferences. The app asks the browser to keep this data persistent. Clearing the site data deletes it, and it is not synced between devices.
- **Fail-safe** — if storage is unavailable (blocked, private mode, full), the app keeps working without saving.

## 15. Mobile and display

- Designed first for phones: compact layouts for game and setup screens on small screens.
- Landscape layout for short viewports.
- Safe-area insets supported (notch, home indicator).
- Responsive layout capped at a comfortable width on tablets and desktops.
- Respects `prefers-reduced-motion`: animations are turned off, and sliding highlights jump straight to the picked option.
- **Works offline** — after the first visit, the app loads and plays with no network (a service worker caches it). Online, the latest version is always loaded.
- **App icon** — a ghost in front of a dartboard, used as the browser tab icon and as the home-screen icon (iOS and Android). The app can be added to the home screen and opens full-screen.

## 16. Party mode

Play one match across several phones: each player follows the match and enters their own darts on their own phone. Single-device play is unchanged.

- **Needs internet.** Every phone of a party connects to our relay (a small Cloudflare Worker), which forwards messages between the host and its guests; it never runs the match. Phones don't need to share a network: a guest on 4G joins a host on Wi-Fi. Solo play stays fully offline and never contacts the relay. Parties work on the GitHub Pages deploys only: the GitLab Pages build has no relay.
- **Host.** The admin's phone hosts the party for its whole length. It owns the config and the dart log, runs the rules and saves the match after every dart, as in solo play. Guests send intents (join, throw a dart, undo a dart of their side's turn in progress) and the host accepts or rejects each one.
- **Room code and invite.** The host gets a 6-character room code (no 0/O, 1/I/L). Guests join by scanning a QR code, opening the shared link (`…/#/join/<CODE>`) or typing the code.
- **Lobby.** Guests add themselves under a unique name, up to 8 players (a guest beyond that is told the party is full); the admin can add players without a phone and link them to a guest later (a guest cannot take such a player by typing their name). The admin's own player counts too: with 8 players, "I'm playing" cannot be turned on. The player list locks when the match starts; later arrivals follow it read-only as spectators.
- **Playing.** A guest enters darts only for their own side on its turn, and undoes only their side's darts of the turn in progress; once a turn is over, only the admin can undo it. The admin can enter darts for any player and undo any dart, across turns. Under "Manage the party" they see who is online, remove a guest's phone (the player stays in the match and the admin enters their darts; the phone shows "You were removed from the party"; removed from the lobby, the player leaves the list; a phone removed while offline is told once it is back, and a removed phone stays out for the rest of the party) and end the match. Ending the match, or a rematch from the winner screen, takes every phone back to the lobby, where spectators and new guests can join. Ending the party disconnects every guest, who sees "Party ended", and frees the room code. A guest's phone vibrates and shows "Your turn" as its turn starts. The caller and sounds play on the host; each guest can turn them on for their own phone, which remembers the choice.
- **Disconnections.** A guest reloading or losing the connection rejoins its player, whether it opened an invite link or typed the code; while offline, the admin can enter its darts. If the host is unreachable, guests show "Waiting for host…" and can't enter darts, then carry on once it is back. A reloaded host takes its lobby or match back under the same room code, so the QR code and links keep working; a phone the admin removed stays out. The host keeps its screen awake while the party runs.
- **Connection failures.** A guest that can't reach the party within about 10 seconds is asked to check their internet connection, or to ask the admin to enter their darts. A host whose connection drops reconnects to the relay on its own and takes its room back; its guests rejoin.
- **History.** The host and every guest phone save the finished match to their own history, so stats and achievements work on each phone. Spectators save nothing.
- **Versions.** A guest running a different version of the app is asked to update before joining.

See [ADR-007](docs/adr/007-multiplayer-host-authoritative-over-webrtc.md) for the party design and [ADR-008](docs/adr/008-party-relay-on-cloudflare.md) for the relay.

## 17. Technical overview

| Area | Details |
| --- | --- |
| Stack | React 19, TypeScript, Vite, Vitest, Playwright (browser tests), oxlint and oxfmt (lint and formatting) |
| Dependencies | `react` and `react-dom` at runtime, plus `qrcode-generator` for party invites, loaded on demand; `wrangler` (dev) runs and deploys the relay |
| Persistence | IndexedDB (match in progress, match history) and `localStorage` (language, last setup, sound settings, easter eggs found, and for parties: the player token, names used, a guest's sound choice, and the party hosted or joined, to pick it up after a reload, with the hosted room's secret, `dart-counter:hosted-room-secret`, to take its room code back); see [ADR-004](docs/adr/004-indexeddb-match-repository.md) |
| Backend | A static front-end, plus one small server for party mode: the relay, a Cloudflare Worker (`relay/`) with one Durable Object per room, which only forwards messages between a party's phones (ADR-008). Run it locally with `npm run relay:dev` (`ws://localhost:8787`) |

### Architecture

A lightweight domain-driven design: see [`GLOSSARY.md`](GLOSSARY.md), the [ADRs](docs/adr/) and the [migration plan](docs/ddd-migration-plan.md). Dependencies only point inward: `ui → application → domain`, and `infrastructure → application`.

```
src/
├── domain/                  Pure, deterministic game rules (no React, no randomness)
│   ├── shared-kernel/         Dart, domain events, replayLog, GameMode contract, round limit
│   ├── x01/                   X01 match: bust, double in/out, legs, sets, checkout, average
│   ├── cricket/               Cricket match, fixed and reroll (crazy) target policies
│   ├── clock/                 Around the Clock match
│   ├── killer/                Killer match: draw for numbers, killers, lives
│   ├── three21/               321 match: bounce and knock-back
│   └── game-mode.contract.test.ts   Rules every game mode must follow
├── application/             Use cases in plain TypeScript
│   ├── modes/                 One module per game mode: deal, stats, calls, history records (ADR-006)
│   ├── match.ts               openMatch, throwDart, undoDart: the match as of its dart log, replayed once
│   ├── match-setup.ts         startMatch, rematch, team sides
│   ├── match-repository.ts    MatchRepository port: current match and history
│   ├── match-persistence.ts   saveProgress, resumeMatch, leaveMatch
│   ├── history.ts             Player records across the match history
│   ├── party/                 Party mode: transport and party-store ports, protocol, intents, lobby, host and guest services, hosting and joining over reloads, room codes (ADR-007)
│   ├── winning-darts.ts       The darts that would win now, for the aim highlight
│   ├── achievements.ts        Achievements earned per player, from the match history
│   └── caller.ts              What a darts caller can announce, and its mood
├── infrastructure/          Adapters to the browser
│   ├── indexeddb-repository.ts   MatchRepository on IndexedDB
│   ├── party/                    Party transports: WebSocket to the relay (phones), in-memory and BroadcastChannel (tests); the party store on localStorage
│   ├── preferences.ts            Language, last setup, sound settings, easter eggs and party data (token, names, sound, hosted and joined party, room secret) in localStorage
│   └── persistent-storage.ts     Asks the browser not to evict our data
└── ui/                      React
    ├── registry.ts            One view per game mode, history chips per rule family
    ├── GameScreen.tsx         Generic game screen: turn, input, undo, winner overlay
    ├── ConfirmDialog.tsx      Modal confirmation on the native <dialog> (quit)
    ├── SegControl.tsx         Segmented control with a sliding highlight (setup)
    ├── modes/x01/             X01 player cards, checkout chip, bust banner
    ├── modes/cricket/         Marks grid, targets strip and roulette
    ├── modes/clock/           Next-target cards and progress bars
    ├── modes/killer/          Number cards with lives and killer badge
    ├── modes/three21/         Score cards, bounce and knock-back banners
    ├── use-match.ts           Holds the match in React state
    ├── Setup.tsx              Game mode selection and options
    ├── setup-controls.tsx     Game settings cards, toggles and steppers shared by setup and the party lobby
    ├── route.ts               The app's hash routes: the invite link to join a party
    ├── back.ts                The phone's Back button: an extra history entry while a screen has a way back
    ├── wake-lock.ts           Keeps the screen awake (X01, the party's host)
    ├── party/                 Party screens: host lobby, join, host and guest match screens, QR code, the hosted party's hook, player status
    ├── Dartboard.tsx, Keypad.tsx, dartLabel.ts, i18n.tsx, styles.css
relay/                       The party relay: a Cloudflare Worker (ADR-008)
├── src/index.ts               The Worker and its Room Durable Object, one per room code: forwards messages, frees the code after a grace period
├── src/wire.ts                The wire format shared with the app's WebSocket adapter
├── test/local-relay.ts        Runs the Worker locally for the tests
└── wrangler.jsonc             Worker config, with a `develop` environment
```

Design notes:
- **Event-sourced state** — a match is its config plus a log of darts; the state is derived by replaying the log. Undo is simply replaying one dart fewer.
- **Domain events** — each dart returns the events it caused (`Bust`, `LegWon`, `TargetsRerolled`…); the UI reacts to the events of the last dart.
- **Deterministic Crazy Cricket** — the reroll pool is dealt before the match starts, so replaying the log always yields the same targets.
- **One contract per game mode** — adding a mode means implementing `GameMode`, one application mode module and one view ([ADR-006](docs/adr/006-mode-modules-and-one-replayed-match.md)).
- **Teams are sides** — the game rules score *sides*; a side is one player or a team. Who throws within a team is derived from the dart log, so undo, resume and history work unchanged ([ADR-005](docs/adr/005-teams-are-sides.md)).
- **Tests** — unit tests for each game mode, a contract suite run against every mode, and use-case tests; browser tests (`e2e/`) check the layouts on a matrix of phones and tablets in both orientations.

## 18. Build, test and deploy

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start the dev server |
| `npm run relay:dev` | Run the party relay locally (`ws://localhost:8787`), for parties against the dev server |
| `npm run build` | Type-check and build for production |
| `npm run preview` | Preview the production build |
| `npm run typecheck` | Type-check only |
| `npm test` | Run the unit tests |
| `npm run test:e2e` | Run the browser tests (Playwright) on the device matrix, against the production preview build |

CI/CD: the app is type-checked, tested and built on every push; the `e2e` job of `.github/workflows/checks.yml` runs the browser tests and uploads their screenshots. **GitHub Pages** (`.github/workflows/pages.yml`) deploys `main` at the site root and `develop` under `/develop/`, each with its own storage. **GitLab Pages** (`.gitlab-ci.yml`) deploys the default branch, without a relay URL, so parties work only on the GitHub Pages deploys. **The party relay** (`.github/workflows/relay.yml`) is deployed with wrangler: `main` to `dart-counter-relay`, `develop` to `dart-counter-relay-develop`.
