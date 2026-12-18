## Live session server
This is the home of the NodeJS live session backend.
It allows a Storyteller and their player to communicate through
a Websocket interface with each other. It only relays messages between
the people in the same session: it stores nothing and knows nothing about the game rules.

You need Node.js 24.15 or later (see `.nvmrc` in the project root).

- `index.js` starts the server in the mode `config.js` picks from the environment.
- `config.js` decides the mode, port and TLS settings (`getConfig`).
- `createServer.js` contains the relay itself. Tests in `tests/server/` start it on a random port.

### Our deployment

The public site (https://letsrerack.com/) uses the server at `wss://live.letsrerack.com/`, set in `VUE_APP_WSS_URL` in
`.env.production` in the project root. Both run on [Render](https://render.com), with their settings in `render.yaml`
in the project root. DNS for `letsrerack.com` is on Cloudflare, with every record set to **DNS only** so Render can
issue the certificates: `@` and `www` point to the static site, `live` to `townsquare-live.onrender.com`.

- **Where:** a Render web service named `townsquare-live`, on the Starter instance type (always on, one instance) in
  the Virginia (US East) region, with the custom domain `live.letsrerack.com`.
- **Access:** the service belongs to Spawnbroker's Render account. Ask him for dashboard access (logs, restarts,
  settings).
- **Redeploying:** Render redeploys by itself when a commit on `main` changes `server/`, `package.json`,
  `package-lock.json`, `.nvmrc` or `render.yaml`. Other changes, such as frontend-only ones, don't restart it. To
  redeploy by hand, use **Manual Deploy → Deploy latest commit** on the service's page in the Render dashboard.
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
| Development | `NODE_ENV=development node index.js` | 8081 | none |
| Behind a TLS proxy (hosting platforms) | `PORT=<port> node index.js` | `$PORT` | provided by the platform's proxy |
| HTTPS (self-hosted VM) | `node index.js` with `cert.pem` and `key.pem` in the working directory | 8080 | from the cert files |

If `PORT` is set, it wins over the other two. In every mode the server listens on all network interfaces and
answers `GET /healthz` with `ok`, for health checks. Any other plain HTTP request returns Prometheus metrics.

> **Only use `PORT` mode behind a proxy that terminates TLS**, such as a hosting platform's load balancer. Never
> expose it directly to the internet: game traffic, including each player's private messages, would be unencrypted.
> On a bare VM, use HTTPS mode.

### Local setup

To run the backend locally, use the following commands from the project root:

```shell
npm install
cd server/
NODE_ENV=development node index.js
```

This will open the backend server on `localhost:8081`. The frontend's
development server (`npm run serve`) already connects to it: the URL is
set by `VUE_APP_WSS_URL` in `.env.development` in the project root.

### Hosting platforms (Replit, Fly.io, Render, ...)

These platforms provide HTTPS themselves and forward plain traffic to your app. Run the server in `PORT` mode:

```shell
npm install
cd server/
PORT=8080 node index.js
```

Set `PORT` to the port the platform forwards to (many platforms set it for you), and don't set
`NODE_ENV=development`. Players then connect to `wss://<your-app-domain>/`: put that URL in `VUE_APP_WSS_URL` in
`.env.production` in the project root.

On any platform:

- Run **exactly one always-on instance**. The server keeps every session in memory: with several instances, a host
  and their players can end up on different ones, and an instance that sleeps or scales down ends running games. Avoid
  free tiers that sleep when idle and autoscaling.
- Build command: `npm ci --omit=dev`, from the project root. Start command: `cd server && node index.js`.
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
npm install
cd server/
node index.js
```

This will make the backend server available at your domain on port 8080.
If you want to have it automatically recover on crash or server restart,
you could use [pm2](https://pm2.keymetrics.io/) with the provided `ecosystem.config.js`.
Remember to renew the certificates before they expire.

### Allowing access from different domains

The backend server only accepts connections coming from pages hosted on
`https://letsrerack.com`, `https://www.letsrerack.com`, `*.github.io` or `localhost` (any port). If you want to use your own domain for the page, add it to
the `ALLOWED_ORIGINS` pattern at the top of `createServer.js`:

```js
const ALLOWED_ORIGINS =
  /^(https:\/\/(www\.)?letsrerack\.com|https?:\/\/([^.]+\.github\.io|localhost)(:\d+)?)$/i;
```
