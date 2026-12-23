## Live session server
This is the home of the NodeJS live session backend.
It allows a Storyteller and their player to communicate through
a Websocket interface with each other. It only relays messages between
the people in the same session: it stores nothing and knows nothing about the game rules.

You need Node.js 24.15 or later (see `.nvmrc` in the project root). The server is its own npm package, with its own
`package.json` and `package-lock.json` in this folder, separate from the site's in the project root. Install and start
it from this folder:

```shell
cd server
npm install
npm start
```

That runs it in HTTPS mode; see [Modes](#modes) for the environment variables that pick another one.

- `start.js` starts the server in the mode `config.js` picks from the environment, and `index.js` is the entry point
  that calls it.
- `config.js` decides the mode, port and TLS settings (`getConfig`).
- `createServer.js` contains the relay itself. Tests in `tests/server/` start it on a random port.
- `grafana-dashboard.json` is a Grafana dashboard for the server's metrics (see [Monitoring](#monitoring)).

### Our deployment

The public site (https://letsrerack.com/) uses the server at `wss://live.letsrerack.com/`, set in `VITE_WSS_URL` in
`.env.production` in the project root. Both run on [Render](https://render.com), with their settings in `render.yaml`
in the project root. DNS for `letsrerack.com` is on Cloudflare, with every record set to **DNS only** so Render can
issue the certificates: `@` and `www` point to the static site, `live` to `townsquare-live.onrender.com`.

- **Where:** a Render web service named `townsquare-live`, on the Starter instance type (always on, one instance) in
  the Virginia (US East) region, with the custom domain `live.letsrerack.com`.
- **Access:** the service belongs to Spawnbroker's Render account. Ask him for dashboard access (logs, restarts,
  settings).
- **Redeploying:** Render redeploys by itself when a commit on `main` changes `server/`, `.nvmrc` or `render.yaml`. Other changes, such as frontend-only ones, don't restart it. To
  redeploy by hand, use **Manual Deploy → Deploy latest commit** on the service's page in the Render dashboard.
- **Monitoring:** a dashboard and a downtime alert in Spawnbroker's Grafana Cloud account (free tier), set up as in
  [Monitoring](#monitoring). `METRICS_TOKEN` is set on the service's **Environment** page in Render and in the
  Grafana Cloud scrape job, and nowhere else.
- **Checking it:** https://live.letsrerack.com/healthz answers `ok`. The service's **Logs** tab should show
  `server starting (plain HTTP behind a TLS proxy) on port 10000` after each deploy.
- A redeploy or restart briefly disconnects running games. Clients reconnect automatically, and the storyteller's
  browser still has the game state.
- If the server's URL changes, update `.env.production`. The site only picks it up when it is next deployed (see below).

### The site

The site is a free Render static site named `townsquare-site` (custom domain `letsrerack.com`; Render redirects
`www.letsrerack.com` to it). It has auto-deploy turned off, so merging to `main` doesn't change it. It deploys when
the **Deploy site** workflow (`.github/workflows/deploy.yml`) calls its deploy hook with the commit to build: when a
release-please release PR is merged, or when someone runs the workflow by hand from the Actions tab. The hook URL is
stored in the GitHub Actions secret `RENDER_DEPLOY_HOOK_URL`; it's a secret because anyone with it can trigger
deploys. To get a new one, use **Settings → Deploy Hook** on the service's page in the Render dashboard.

### Modes

| Mode | Start with | Port | TLS |
|---|---|---|---|
| Development | `NODE_ENV=development npm start` | 8081 | none |
| Behind a TLS proxy (hosting platforms) | `PORT=<port> npm start` | `$PORT` | provided by the platform's proxy |
| HTTPS (self-hosted VM) | `npm start` with `cert.pem` and `key.pem` in the working directory | 8080 | from the cert files |

If `PORT` is set, it wins over the other two. In every mode the server listens on all network interfaces and
answers `GET /healthz` with `ok`, for health checks. Metrics are off unless `METRICS_TOKEN` is set (see
[Metrics](#metrics)); other plain HTTP requests get `404`.

> **Only use `PORT` mode behind a proxy that terminates TLS**, such as a hosting platform's load balancer. Never
> expose it directly to the internet: game traffic, including each player's private messages, would be unencrypted.
> On a bare VM, use HTTPS mode.

### Player identity

Each player has a private key that only their browser and this server see. A player connects to
`/<channel>/<playerId>` and offers two WebSocket subprotocols: `townsquare`, then their key (64 hex digits). The
server answers with `townsquare` and knows the player by the id derived from the key: the first 128 bits of its
SHA-256 digest, in hex. The id in the path is ignored. Others can see a player's id but can't
connect as them, so only the player receives direct messages sent to their id. The key goes in a header rather than
the URL because proxies log URLs more often than headers.

### Session hosts

Hosting a session creates a private host key, and the session id is derived from it: the first 80 bits of the
SHA-256 digest of `session:` and the key, in hex (`sessionIdFor`). The storyteller connects to `/<session id>/host`,
offering `townsquare` and the host key the same way players offer theirs. For a session id in that format, the server
only accepts a host whose key derives that id. So nobody else can host the session, even while the storyteller is
disconnected or after a server restart, and the server still stores nothing. Session ids are also too long to guess,
so the link is needed to join.

A storyteller who proves the key replaces any host connection already open in the session: usually their own
connection that dropped but hasn't timed out yet. The old connection is closed normally, with a reason, so it doesn't
reconnect and take the session back. A second host without the key is refused while a host is connected.

If the storyteller is gone for good, nobody can take over the session: someone else hosts a new one and shares its
link. They can bring the game across with the Game State JSON dialog, if they have a copy.

Every message the server relays goes out as `[command, params, from]`, with `from` set to the sender's player id or
`host`. Anything else the sender appended is dropped, so receivers can trust `from`.

Older versions of the app connect without keys: players are known by the id in their path, and hosts pick their own
session names. To keep them working until they update, the server still accepts these, unless the id has the format
of a derived player or session id: that would let anyone connect as a player who has a key, or host a session started
with one. Remove this once no released version of the site connects without keys.

### Metrics

The server can report Prometheus metrics: how many players are connected (`players_concurrent`), how many sessions
are running (`channels_concurrent`), message counts (`messages_incoming`, `messages_outgoing`) and why connections
were dropped (`connection_terminated_host`, `connection_terminated_spam`, `connection_terminated_timeout`,
`connection_terminated_identity`). They contain only totals, never session names.

Metrics are off by default. To turn them on, set the `METRICS_TOKEN` environment variable to a long random secret,
for example from `openssl rand -hex 32`. The server then serves them at `GET /metrics` to requests that send the
token as a bearer token, and answers `401` to any other request for `/metrics`:

```shell
curl -H "Authorization: Bearer <your-token>" https://<your-server>/metrics
```

There are no user accounts: the token is a shared secret between the server and your metrics collector. Configure
your collector (Prometheus, Grafana Cloud, ...) to scrape `/metrics` with it as a bearer token. Keep the token out
of the repository: set it in your hosting platform's environment settings (on Render: the service's
**Environment** page). To replace it, change it there and in the collector.

Counters start from zero whenever the server restarts.

Besides the relay's own metrics, the server reports Node.js process metrics such as CPU time
(`process_cpu_seconds_total`), memory (`process_resident_memory_bytes`, `nodejs_heap_size_used_bytes`) and
event-loop lag (`nodejs_eventloop_lag_p99_seconds`). Every metric has the label `app="clocktower-online"`.

### Monitoring

This is how we watch our server, and how to do the same for yours with [Grafana Cloud](https://grafana.com/)'s free
tier. Any Prometheus-compatible service works similarly.

1. **Turn on metrics.** Generate a token (`openssl rand -hex 32`) and set it as `METRICS_TOKEN` on the server. On
   Render, saving an environment variable restarts the service, which briefly disconnects running games.
2. **Scrape them.** In Grafana Cloud, add the **Metrics Endpoint** integration and create a scrape job for
   `https://<your-server>/metrics` with **Bearer** authentication and the token. Enter the token alone, without
   `Bearer` in front. Use **Test connection** before saving. Grafana scrapes every minute.
3. **Import the dashboard.** In Grafana, go to **Dashboards → New → Import**, upload `server/grafana-dashboard.json`,
   and pick your Grafana Cloud Prometheus data source. It shows players online, games running, message traffic,
   terminated connections, CPU, memory and event-loop lag. CPU is the share of one core: compare it with your instance
   type.
4. **Alert when the server is down.** In Grafana Cloud's **Synthetic Monitoring** app, add an **HTTP** check for
   `https://<your-server>/healthz`, then turn on its failed-check alert and choose where alerts
   go, such as your email. One check per minute from one or two probe locations fits in the free tier.

When the server restarts, the dashboard shows a gap of a minute or so and the counters start again from zero; the
dashboard's rates and totals handle that. To change the dashboard, edit it in Grafana, export it as JSON
(**Share → Export**, with **Export for sharing externally** off), and replace `server/grafana-dashboard.json`. The
dashboard's tests check that every query uses a metric the server reports.

### Local setup

To run the backend locally, use the following commands from the project root:

```shell
cd server
npm install
NODE_ENV=development npm start
```

This will open the backend server on `localhost:8081`. The frontend's
development server (`npm run serve`) already connects to it: the URL is
set by `VITE_WSS_URL` in `.env.development` in the project root.

### Hosting platforms (Replit, Fly.io, Render, ...)

These platforms provide HTTPS themselves and forward plain traffic to your app. Run the server in `PORT` mode:

```shell
cd server
npm install
PORT=8080 npm start
```

Set `PORT` to the port the platform forwards to (many platforms set it for you), and don't set
`NODE_ENV=development`. Players then connect to `wss://<your-app-domain>/`: put that URL in `VITE_WSS_URL` in
`.env.production` in the project root.

On any platform:

- Run **exactly one always-on instance**. The server keeps every session in memory: with several instances, a host
  and their players can end up on different ones, and an instance that sleeps or scales down ends running games. Avoid
  free tiers that sleep when idle and autoscaling.
- Build command: `cd server && npm ci --omit=dev`. Start command: `cd server && npm start`. If the platform lets you
  set a root directory instead, set it to `server` and use `npm ci --omit=dev` and `npm start`.
- The runtime needs Node.js 24.15 or later.
- Use `/healthz` if the platform asks for a health check path.

#### Render

`render.yaml` in the project root is a Render Blueprint with all of the above. To create your own service from it, use
**New → Blueprint** in the Render dashboard and pick your fork. Render sets `PORT` itself (10000).

### Self-hosted VM with HTTPS

Generate a `cert.pem` and `key.pem` file for the domain that your
live session backend will be available under, for example with [Let's Encrypt](https://letsencrypt.org/).
Copy or symlink these 2 files into your `server/` folder and then run
the following commands from the project root:

```shell
cd server
npm ci --omit=dev
npm start
```

This will make the backend server available at your domain on port 8080.
If you want to have it automatically recover on crash or server restart,
you could use [pm2](https://pm2.keymetrics.io/) with the provided `ecosystem.config.js`.
Remember to renew the certificates before they expire.

### Allowing access from different domains

The backend server only accepts connections coming from pages hosted on
`https://letsrerack.com`, `https://www.letsrerack.com` or `localhost` (any port). If you want to use your own domain
for the page, add it to the `ALLOWED_ORIGINS` pattern at the top of `createServer.js`:

```js
const ALLOWED_ORIGINS =
  /^(https:\/\/(www\.)?letsrerack\.com|https?:\/\/localhost(:\d+)?)$/i;
```
