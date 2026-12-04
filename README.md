# Dart Counter

A mobile-first dart scoring web app. Pick a game, enter the players, and tap the dartboard (or a keypad) to record each dart. Rules, scores and stats are computed for you.

- **Six game modes:** X01 (301 / 501 / 701), Cricket, Crazy Cricket, Around the Clock, Killer and 321
- **Solo or team play** for 1 to 8 players
- **Undo** any dart, and the match is **resumed** after a refresh or restart
- **Match history** and per-player career stats (average, 180s, checkout rate, MPR…)
- **Achievements**, a darts caller, and a few hidden easter eggs
- **English and French**
- **Works offline** and can be installed on a phone's home screen (party mode needs internet; solo play does not)
- **Party mode:** each player enters their own darts on their own phone, joining the admin's phone by QR code or room code
- **Your data stays on your device:** matches, history and preferences live in the browser (IndexedDB and `localStorage`), with no account. The one server is the party relay (a Cloudflare Worker, `relay/`, see ADR-008), which only forwards a party's messages between phones and keeps none of them

See [FEATURES.md](FEATURES.md) for the full rules and features of each mode.

## Getting started

Requirements: Node.js 24 (the version used in CI).

```sh
npm install
npm run dev
```

Then open the URL that Vite prints. To play a party locally, also run the relay in a second terminal: `npm run relay:dev` (the dev app connects to `ws://localhost:8787`).

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start the dev server |
| `npm run relay:dev` | Run the party relay Worker locally (`wrangler dev`, port 8787) |
| `npm run build` | Type-check and build for production (into `dist/`) |
| `npm run preview` | Preview the production build |
| `npm run typecheck` | Type-check only |
| `npm run lint` | Lint with [oxlint](https://oxc.rs/docs/guide/usage/linter) |
| `npm run format` | Format with [oxfmt](https://oxc.rs/docs/guide/usage/formatter) (`npm run format:check` only checks) |
| `npm test` | Run the unit tests (Vitest) |
| `npm run test:e2e` | Run the browser tests (Playwright) against the production preview build; first install the browser with `npx playwright install chromium` |

## Tech stack

React 19, TypeScript, Vite, Vitest and Playwright. The runtime dependencies are `react`, `react-dom` and `qrcode-generator` (loaded on demand for party invites). The party relay is a Cloudflare Worker (`relay/`), developed and deployed with wrangler.

## Architecture

A lightweight domain-driven design. Dependencies point inward: `ui → application → domain`, and `infrastructure → application`.

```
src/
├── domain/          Pure, deterministic game rules, one folder per game mode
├── application/     Use cases: match, setup, persistence, history, achievements, caller, party
├── infrastructure/  Browser adapters: IndexedDB, preferences, service worker, party transports
└── ui/              React screens, dartboard, keypad and one view per game mode
```

Key ideas:

- **The dart log is the source of truth:** a match is its config plus the darts thrown, and its state is derived by replaying them. Undo replays one dart fewer.
- **One contract per game mode:** adding a mode means implementing `GameMode`, one application mode module and one view.
- **Teams are sides:** the rules score sides, where a side is one player or a team.
- **Parties are host-authoritative:** the admin's phone owns the dart log; guests send intents and replay the snapshots it sends back.
- **The relay only forwards:** every phone of a party holds a WebSocket to our relay, which passes messages between the host and its guests and never runs the match (ADR-008).

Further reading:

- [GLOSSARY.md](GLOSSARY.md): the domain vocabulary used in code, docs and commits
- [docs/adr/](docs/adr/): architecture decision records
- [FEATURES.md § Technical overview](FEATURES.md#17-technical-overview): the detailed source layout

## Contributing

Commits follow [Conventional Commits](https://www.conventionalcommits.org/). Git hooks are managed by [prek](https://github.com/j178/prek), installed through [mise](https://mise.jdx.dev/):

```sh
mise install
prek install
```

The hooks run basic file checks, the formatting check (oxfmt), the lint (oxlint), the type-check, the tests and the commit message check.

The formatter covers the code and config files; Markdown, CSS and HTML are left as written. The lint denies every rule of oxlint's `correctness` category; the few rules in `.oxlintrc.json` set to `warn` still have findings in the code and are reported without failing the check until they are fixed. CI runs the same hooks on every push and pull request.

## Deployment

- **GitHub Pages** (`.github/workflows/pages.yml`): `main` is served at the site root and `develop` under `/develop/`, each with its own storage.
- **GitLab Pages** (`.gitlab-ci.yml`): deploys the default branch. It is built without a relay URL, so parties only work on the GitHub Pages deploys (see ADR-008): there, hosting or joining a party says parties are unavailable. Solo play works on both.
- **Party relay** (`.github/workflows/relay.yml`): wrangler deploys the Worker of `relay/` on every push, `main` to the `dart-counter-relay` Worker and `develop` to `dart-counter-relay-develop` (the `develop` env of `relay/wrangler.jsonc`). The Pages builds point at the matching relay: `wss://dart-counter-relay.<subdomain>.workers.dev` and `wss://dart-counter-relay-develop.<subdomain>.workers.dev`.

### Party relay settings

Set these in the GitHub repository settings (Secrets and variables → Actions). Until all three are set, the relay deploy is skipped (not failed) and the Pages builds have no relay URL: the deployed site then says parties are unavailable when one is hosted or joined.

| Name | Kind | Value |
| --- | --- | --- |
| `CLOUDFLARE_API_TOKEN` | secret | A Cloudflare API token from the "Edit Cloudflare Workers" template |
| `CLOUDFLARE_ACCOUNT_ID` | secret | The Cloudflare account ID (Workers & Pages overview, right-hand column) |
| `CLOUDFLARE_WORKERS_SUBDOMAIN` | variable | The account's `workers.dev` subdomain, e.g. `mobewb` for `*.mobewb.workers.dev` |

The app reads the relay URL at build time from `VITE_RELAY_URL`. Without it, the dev server (`npm run dev`) uses the local relay, `ws://localhost:8787`; a production build has no relay, and its party screens say parties are unavailable rather than try a relay that isn't there. The relay runs on the Workers Free plan (SQLite-backed Durable Objects, WebSocket hibernation).
