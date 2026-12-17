# CLAUDE.md

Guidance for working in this repository.

## Project

An unofficial online Grimoire and Town Square for running Blood on the Clocktower games remotely. It is a
continuation of [bra1n/townsquare](https://github.com/bra1n/townsquare) (GPL-3.0); keep the LICENSE and the
attribution in the README intact.

Two parts:
- **Frontend** (`src/`): Vue 2 single-page app with Vuex, built with Vue CLI 5 (webpack). No router, no backend API.
- **Live session server** (`server/index.js`): a Node WebSocket relay. It forwards messages between a storyteller
  ("host") and players in the same channel. It stores nothing and knows nothing about game rules.

## Commands

```bash
npm install                       # install dependencies
npm run serve                     # dev server with hot reload (http://localhost:8080)
npm run build                     # production build into dist/
npm run lint                      # ESLint + Prettier, auto-fixes
npm run lint-ci                   # lint without fixing, fails on any warning
npm test                          # run the tests once (Vitest)
npm run test:watch                # re-run tests on file changes

# live session server, local mode (plain ws on port 8081, no certs needed)
cd server && NODE_ENV=development node index.js
```

The live session server URL comes from `VUE_APP_WSS_URL`: `.env.development` (used by `npm run serve`) points to the
local server at `ws://localhost:8081/`, `.env.production` (used by `npm run build`) to the production server. Personal
overrides go in `.env.development.local`, which git ignores. `VUE_APP_*` values are built into the public site, so
never put secrets in them.

Use the Node version in `.nvmrc` (24; CONTRIBUTING.md recommends fnm). `npm install` fails on older Node because of
`engines` in `package.json` and `engine-strict=true` in `.npmrc`.

Tests use Vitest with `@vue/test-utils` 1 and jsdom (`vitest.config.js`). They live in `tests/`, mirror `src/`, and are
named `*.spec.js`. Vite only runs the tests; the app is built by Vue CLI (webpack), so components that load images
with webpack `require()` (e.g. `Token.vue`, `Player.vue`) need extra setup before they can be tested. `LiveSession` is
a named export of `src/store/socket.js` so tests can construct it with a fake store.

## Architecture

- `src/main.js`: entry point. Registers Font Awesome icons. **New icons must be added to the `faIcons`/`fabIcons`
  lists here** or they will not render.
- `src/store/index.js`: root Vuex store (grimoire settings, edition, roles, fabled, jinxes) plus the
  `players` and `session` modules in `src/store/modules/`.
- `src/store/persistence.js`: a Vuex plugin that loads state from `localStorage` on startup and writes it back on
  mutations. New state that should survive a reload needs a load branch and a save case here.
- `src/store/socket.js`: the `LiveSession` client, installed as a Vuex plugin. It subscribes to store mutations and
  sends them over the WebSocket, and applies incoming messages back to the store. The host's browser is the source
  of truth; players follow it.
- `src/components/`: `App.vue` → `TownSquare.vue` (seat circle) → `Player.vue` / `Token.vue`; `Menu.vue`,
  `Vote.vue`, `TownInfo.vue`, and modal dialogs in `components/modals/` (all built on `Modal.vue`).
- Game data is static JSON in `src/`: `roles.json` (characters), `editions.json`, `fabled.json`, `hatred.json` (jinxes),
  `game.json` (player-count setup table).

### Adding live-synced state

A change that players must see usually touches four places:
1. A mutation in the relevant store module.
2. A `send...` method in `socket.js` that calls `this._send(command, params)` (or `_sendDirect` for one player).
3. A `case` in `_handleMessage` and an `_update...`/`_handle...` method that applies it.
4. A `case` in the `store.subscribe` handler at the bottom of `socket.js` that calls the send method.

Guard incoming updates with `this._isSpectator` checks as the existing handlers do: hosts must not accept game
state from players.

## Code conventions

Follow the existing style; match the surrounding file.

- Formatting is Prettier 3 with its defaults (double quotes, semicolons, 2-space indent, trailing commas,
  parentheses around arrow-function parameters), enforced through ESLint. Run `npm run lint` to auto-format rather
  than formatting by hand.
- Vue 2 Options API (`data`, `computed`, `methods`). Read state with `mapState` / `mapGetters`; change it with
  `this.$store.commit("module/mutation", payload)`. Most changes are direct mutations; actions are rare (e.g. `players/randomize`, `players/clearRoles`).
- Simple setters use the `set(key)` / `toggle(key)` helper pattern in the store modules.
- JSDoc comments (`@param`) on store and socket functions.
- Styles: `<style scoped lang="scss">` in each component; shared variables in `src/vars.scss`, breakpoints in
  `src/media.scss`.
- Do not commit `dist/` or `*.pem` files.

## Rules

- **Never do anything with git or GitHub on the user's behalf.** The user handles all version control. Locally, this
  means no staging, committing, branching, checking out, stashing, merging, rebasing, resetting or tagging. On
  GitHub, it means no pushing, opening or merging pull requests, commenting, managing issues, releases, repos or
  settings, or triggering workflows, whether through `git`, `gh` or the API. Read-only commands such as `git status`,
  `git diff` and `git log` are fine for understanding the code. Make changes in the working tree and tell the user
  what is ready to commit.
- **Work is not done until it passes linting and has tests.** `npm run lint-ci` must pass, and every change must come
  with tests that cover it, with all tests passing. Don't report work as finished otherwise; say what is still failing
  or missing.

## Workflow

- The user works on branches off `main` and opens pull requests against `main`.
- PRs are squash-merged, so the **PR title becomes the commit message** and must follow
  [Conventional Commits](https://www.conventionalcommits.org/): `type: description` or `type(scope): description`
  (`feat`, `fix`, `docs`, `refactor`, `test`, `chore`, `ci`, `perf`, ...). `.github/workflows/pr-title.yml` enforces it.
  When suggesting a commit message or PR title, use this format.
- **Do not edit `CHANGELOG.md` by hand.** release-please (`.github/workflows/release-please.yml`) generates it from
  the commits on `main`: `feat` bumps the minor version, `fix` the patch, `feat!` or a `BREAKING CHANGE:` footer the
  major. It keeps a release PR open; merging that PR tags the version and publishes a GitHub Release. Config lives in
  `release-please-config.json` and `.release-please-manifest.json`; don't bump `version` in `package.json` manually.
- Run `npm run build` before opening a PR to make sure it compiles.
- **Merging to `main` deploys**: `.github/workflows/deploy.yml` builds and publishes `dist/` to the `gh-pages` branch.

## Gotchas

- The WebSocket URL is set in `.env.production`; an environment variable of the same name at build time overrides it.
  If `VUE_APP_WSS_URL` is empty, `LiveSession` refuses to connect and logs an error.
- The server only accepts connections from origins matching the `verifyClient` regex in `server/index.js`. A new
  domain must be added there.
- `vue.config.js` `publicPath` must match where the site is served (e.g. `/townsquare/` for a GitHub Pages project site).
- In production the server needs `cert.pem` and `key.pem` in `server/` and listens on 8080; any plain HTTP request
  to it returns Prometheus metrics.
- Character art in `src/assets/icons/` and `src/assets/editions/` belongs to The Pandemonium Institute, not this
  project; the GPL does not cover it.
