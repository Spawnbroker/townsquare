# CLAUDE.md

Guidance for working in this repository.

## Project

An unofficial online Grimoire and Town Square for running Blood on the Clocktower games remotely. It is a
continuation of [bra1n/townsquare](https://github.com/bra1n/townsquare) (GPL-3.0); keep the LICENSE and the
attribution in the README intact.

Two parts:
- **Frontend** (`src/`): Vue 3 single-page app with Vuex 4, built with Vite. No router, no backend API.
- **Live session server** (`server/`): a Node WebSocket relay. It forwards messages between a storyteller
  ("host") and players in the same channel. It stores nothing and knows nothing about game rules.
  `server/createServer.js` holds the relay, `server/config.js` picks the mode from the environment (`getConfig`),
  `server/start.js` starts it in that mode (`startServer`), and `server/index.js` is the entry point that calls
  `startServer` with the real environment. It is its own npm package: its dependencies go in `server/package.json` (with
  its own lockfile), never the root one. Tests are in `tests/server/`; `start.spec.js` tests startup in-process, and
  `index.spec.js` runs `index.js` as a child process to check the entry point is wired up.

## Commands

```bash
npm install                       # install dependencies
npm run serve                     # dev server with hot reload (http://localhost:8080)
npm run build                     # production build into dist/
npm run preview                   # serve the dist/ build locally to check it
npm run lint                      # ESLint + Prettier, auto-fixes
npm run lint-ci                   # lint without fixing, fails on any warning
npm test                          # run the tests once (Vitest)
npm run test:watch                # re-run tests on file changes
npm run test:coverage             # tests plus a coverage table; HTML report in coverage/index.html

# live session server, local mode (plain ws on port 8081, no certs needed)
cd server && NODE_ENV=development npm start

# live session server behind a TLS proxy (we host on Render.com)
cd server && PORT=8080 npm start
```

The live session server URL comes from `VITE_WSS_URL`: `.env.development` (used by `npm run serve`) points to the
local server at `ws://localhost:8081/`, `.env.production` (used by `npm run build`) to the production server. Personal
overrides go in `.env.development.local`, which git ignores. `VITE_*` values are built into the public site, so
never put secrets in them.

Use the Node version in `.nvmrc` (24; CONTRIBUTING.md recommends fnm). `npm install` fails on older Node because of
`engines` in `package.json` and `engine-strict=true` in `.npmrc`.

Tests use Vitest with `@vue/test-utils` 2 and jsdom. `vite.config.js` configures both the build and the tests (its
`test` section). Where test files go is a rule (see Rules below): `tests/unit/` mirrors `src/`, `tests/server/` mirrors
`server/`. How to write them is under Writing tests. `LiveSession` is a named export of `src/store/socket.js` so tests
can construct it directly.

## Architecture

- `index.html` (project root): the page Vite builds. It loads `src/main.js`, the entry point.
- `src/icons.js` registers the Font Awesome icons: **new icons must be added to its `faIcons`/`fabIcons` lists** or
  they will not render (`tests/unit/icons.spec.js` checks every icon a template names).
- `src/store/index.js`: root Vuex store (grimoire settings, edition, roles, fabled, jinxes) plus the
  `players` and `session` modules in `src/store/modules/`.
- `src/store/persistence.js`: a Vuex plugin that loads state from `localStorage` on startup and writes it back on
  mutations. New state that should survive a reload needs a load branch and a save case here.
- `src/store/socket.js`: the `LiveSession` client, installed as a Vuex plugin. It subscribes to store mutations and
  sends them over the WebSocket, and applies incoming messages back to the store. The host's browser is the source
  of truth; players follow it.
- `src/store/identity.js`: identities, derived with SHA-256 the same way the server derives them. Each player has a
  random private key, kept in `localStorage` (not in the store), and a public player id derived from it. Hosting a
  session creates a private host key, and the session id is derived from that, so only its storyteller can host it.
  Keys only ever go to the server; everyone else sees only the ids.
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

Every relayed message arrives as `[command, params, from]`, where the server sets `from` to the sender's player id
or `"host"`, replacing anything the sender put there. To decide who sent something (whose seat, vote or pronouns),
use `from`, never a player id inside `params`: those can be faked. Players only apply commands in `HOST_COMMANDS`
when `from` is `"host"`; add a new host-only command there.

## Code conventions

Follow the existing style; match the surrounding file.

- Formatting is Prettier 3 with its defaults (double quotes, semicolons, 2-space indent, trailing commas,
  parentheses around arrow-function parameters), enforced through ESLint. Run `npm run lint` to auto-format rather
  than formatting by hand.
- Vue 3 Options API (`data`, `computed`, `methods`); declare the events a component emits in `emits`. Read state with `mapState` / `mapGetters`; change it with
  `this.$store.commit("module/mutation", payload)`. Most changes are direct mutations; actions are rare (e.g. `players/randomize`, `players/clearRoles`).
- Simple setters use the `set(key)` / `toggle(key)` helper pattern in the store modules.
- JSDoc comments (`@param`) on store and socket functions.
- Keep other comments rare. Write one only to explain *why* code is the way it is, when that would otherwise be
  confusing (a workaround, a constraint, a non-obvious decision). Don't write comments that say *what* the code does
  or what a change did: that is code that doesn't compile, and it goes out of date quickly. Make the code itself
  clear instead.
- Styles: `<style scoped lang="scss">` in each component; shared variables in `src/vars.scss`, breakpoints in
  `src/media.scss`.
- Do not commit `dist/` or `*.pem` files.

## Writing tests

Test behaviour, not implementation: what a user or another part of the app can observe. Such tests survive
refactors.

- Components: check what they render, which events they emit and which mutations they commit. Drive them the way a
  user would, by triggering clicks and input on rendered elements, and set them up through props, slots and the store.
  Don't read or set internal state, and don't call or spy on component methods.
- Mount components with `mountComponent` from `tests/unit/helpers/mount.js`. It mounts into the page with the app's real store, returns the mutations committed from mounting on, and stubs `font-awesome-icon`. Arrange store state with its `setupStore` option, so setup mutations aren't recorded. `tests/unit/setup.js` replaces the store's live session plugin with one that does nothing, so
  committing `session/setSessionId` in a test doesn't try to connect.
- Store modules: commit mutations and check the resulting state and getters.
- `LiveSession`: check the messages it sends and the commits that incoming messages cause. Drive it through the fake
  WebSocket in `tests/unit/helpers/fakeWebSocket.js` (open, deliver messages, close) and use the real store, reset
  with `resetStore` from the mount helper, rather than calling its private methods or setting its private state.
- Server: talk to it over real connections and HTTP requests, and check what clients receive.
- Don't fix random results (e.g. mock `Math.random`) to force particular picks. Check what holds for any outcome
  (counts, which set the picks come from), and when a test needs a particular state, create it the way a user would.
- Name each test after the behaviour it checks.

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
- **Every code change gets tests, including in files that have none yet.** Whenever you change code in `src/` or
  `server/` (a new feature, a bug fix, a refactor, an entry point, an error message, a one-line tweak), write tests
  that cover the changed behaviour in the same piece of work. If the file has no spec yet, create one (path per the
  next rule). If the code is hard to test as written, as with a module that starts a server when loaded, make it
  testable (extract the logic into a function or module, or run it as a child process) instead of skipping tests. A
  manual check (running the server, curl, the browser) is extra evidence, not a substitute. Before reporting work as
  done, go through every code file you changed and name the tests that cover it; if one has none, you're not done.
- **Test files mirror the file they test.** One spec file per source file, with the same name plus `.spec.js`, at the
  same relative path: `src/<path>/<name>.js|.vue` → `tests/unit/<path>/<name>.spec.js`, and
  `server/<path>/<name>.js` → `tests/server/<path>/<name>.spec.js`. For example, `src/store/modules/session.js` →
  `tests/unit/store/modules/session.spec.js`, `src/components/modals/Modal.vue` →
  `tests/unit/components/modals/Modal.spec.js`, `server/createServer.js` → `tests/server/createServer.spec.js`. Name
  the top-level `describe` after the file or its export, not after a concept ("relay", "voting"). Before creating a
  test file, work out the path from the source file's path, and add to the existing spec if there is one.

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
- **Releases deploy the site, not merges**: the site (https://letsrerack.com/) is a Render static site
  (`townsquare-site` in `render.yaml`) with auto-deploy off. `.github/workflows/deploy.yml` calls its deploy hook
  (secret `RENDER_DEPLOY_HOOK_URL`) with the release commit when release-please creates a release (merging its release
  PR), or when run by hand from the Actions tab. Merging to `main` alone does not change the live site.
- **The live session server deploys from `main`**: it runs on Render at `live.letsrerack.com` (`render.yaml`; details in
  `server/README.md`), which redeploys when a commit on `main` changes `server/`, `.nvmrc` or `render.yaml`. A redeploy briefly disconnects running games.

## Writing issues

When drafting tickets for the user to file, keep them brief and to the point:
- Say what needs to happen and why, at the level of the goal ("upgrade all libraries to Vue 3"), not a plan of the
  work. Don't list individual files, functions, libraries or versions; the details get worked out when the work is
  done.
- A short summary and a few acceptance criteria are enough. Leave out step-by-step proposals and long checklists.
- Put each body in a fenced code block so the raw markdown can be copied into GitHub.

## Gotchas

- Deriving a player id needs `crypto.subtle`, which browsers only offer on secure origins: HTTPS or `localhost`.
  Joining a session as a player from a plain-HTTP address, such as the dev server opened by LAN IP on a phone, fails.
- The server deploys when merged, the site only on a release, so a server change must keep working with the
  previous release of the site. The server still accepts players and hosts from versions of the app without keys,
  unless they name a derived player or session id; drop that once no released version needs it.

- The WebSocket URL is set in `.env.production`; an environment variable of the same name at build time overrides it.
  If `VITE_WSS_URL` is empty, `LiveSession` refuses to connect and logs an error.
- The server only accepts connections from origins matching `ALLOWED_ORIGINS` in `server/createServer.js`. A new
  domain must be added there.
- Coverage PR comments use two workflows: `test.yml` runs `npm run test:coverage` and uploads the JSON reports as an
  artifact; `coverage.yml` (`workflow_run`, so it runs from `main` and only takes effect once merged) downloads them
  and comments, which also works for pull requests from forks. `coverage.yml` has write access: never make it check
  out, install or run pull request code. The coverage action is pinned to a commit SHA; update the SHA and its
  version comment together.
- The site is built for the web root (`/`), as letsrerack.com serves it; `npm run build -- --base=<path>` builds it for
  a sub-path. Vite rewrites paths in `index.html`, CSS and imports to match, but not plain strings: refer to files in
  `public/` from code through `import.meta.env.BASE_URL`, and to images in `src/assets/` through an import or the
  helpers in `src/images.js` (Vite has no `require()`).
- Server modes (see `server/README.md`): `PORT` set means plain HTTP on that port, only for running behind a
  TLS-terminating proxy; `NODE_ENV=development` means plain HTTP on 8081; otherwise HTTPS on 8080 with `cert.pem` and
  `key.pem` from the working directory. Every mode answers `GET /healthz` with `ok`. Prometheus metrics are
  served at `GET /metrics` only when `METRICS_TOKEN` is set, to requests that send it as `Authorization: Bearer
  <token>`; other plain HTTP requests get 404. Keep session (channel) names out of metrics. Hosting needs a single always-on instance (e.g. Render Starter, not the free instance
  type, which sleeps), because sessions live in memory.
- Character art in `src/assets/icons/` and `src/assets/editions/` belongs to The Pandemonium Institute, not this
  project; the GPL does not cover it.
