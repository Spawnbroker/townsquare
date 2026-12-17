## Live session server
This is the home of the NodeJS live session backend.
It allows a Storyteller and their player to communicate through
a Websocket interface with each other. It only relays messages between
the people in the same session: it stores nothing and knows nothing about the game rules.

You need Node.js 24.15 or later (see `.nvmrc` in the project root).

- `index.js` starts the server in the mode `config.js` picks from the environment.
- `config.js` decides the mode, port and TLS settings (`getConfig`).
- `createServer.js` contains the relay itself. Tests in `tests/server/` start it on a random port.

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

#### Replit

- Use a **Reserved VM** deployment, **not Autoscale**. The server keeps every session in memory, so it must run as
  exactly one always-on instance. With Autoscale, a host and their players can end up on different instances, and
  scaling down ends running games.
- Run command: `cd server && node index.js`, with `PORT` set in the deployment's environment to the port that
  `.replit` exposes (`localPort` in its `[[ports]]` section).
- The runtime needs Node.js 24.15 or later: `npm install` refuses older versions (`engine-strict` in `.npmrc`).
- Use `/healthz` if the deployment asks for a health check path.
- A redeploy restarts the server and briefly disconnects running games. Clients reconnect automatically, and the
  storyteller's browser still has the game state.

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
github.io, localhost, clocktower.online or eddbra1nprivatetownsquare.xyz. If you
want to use your own domain for the page, add it to the `ALLOWED_ORIGINS`
pattern at the top of `createServer.js`:

```js
const ALLOWED_ORIGINS =
  /^https?:\/\/([^.]+\.github\.io|localhost|clocktower\.online|eddbra1nprivatetownsquare\.xyz)/i;
```
