const crypto = require("crypto");
const http = require("http");
const https = require("https");
const WebSocket = require("ws");
const client = require("prom-client");

const PING_INTERVAL = 30000; // 30 seconds

// clients with a key offer this WebSocket subprotocol, followed by the key as a second one: players their player
// key, the storyteller the session's host key
const PROTOCOL = "townsquare";
const KEY = /^[0-9a-f]{64}$/;
// the format of player ids derived from a key (see playerIdFor); older clients pick their own, shorter ids
const DERIVED_PLAYER_ID = /^[0-9a-f]{32}$/;
// the format of session ids derived from a host key (see sessionIdFor); older clients host sessions with shorter names
const DERIVED_SESSION_ID = /^[0-9a-f]{20}$/;

// only pages served from these origins may connect
const ALLOWED_ORIGINS =
  /^(https:\/\/(www\.)?letsrerack\.com|https?:\/\/localhost(:\d+)?)$/i;

/**
 * Whether a page served from this origin may connect to the relay.
 * @param origin the Origin header the browser sent, e.g. "https://letsrerack.com"
 * @returns {boolean}
 */
function isAllowedOrigin(origin) {
  return !!origin && ALLOWED_ORIGINS.test(origin);
}

/**
 * Whether a request carries the metrics token as "Authorization: Bearer <token>".
 * @param authorization the request's Authorization header, if any
 * @param token the configured metrics token
 * @returns {boolean}
 */
function hasMetricsToken(authorization, token) {
  const match = /^Bearer (.+)$/.exec(authorization || "");
  if (!match) return false;
  // compare digests so the comparison takes the same time whatever the input, and lengths never differ
  const digest = (value) => crypto.createHash("sha256").update(value).digest();
  return crypto.timingSafeEqual(digest(match[1]), digest(token));
}

/**
 * The public player id that belongs to a private player key: the first 128 bits of the key's SHA-256 digest, in hex.
 * Anyone may know the id; only the key's owner can connect as it.
 * @param key the player's private key, 64 hex digits
 * @returns {string}
 */
function playerIdFor(key) {
  return crypto.createHash("sha256").update(key).digest("hex").slice(0, 32);
}

/**
 * The session id that belongs to a private host key: the first 80 bits of the SHA-256 digest of "session:" and the
 * key, in hex. Anyone may know the id; only the key's owner can host the session.
 * @param key the session's private host key, 64 hex digits
 * @returns {string}
 */
function sessionIdFor(key) {
  return crypto
    .createHash("sha256")
    .update("session:" + key)
    .digest("hex")
    .slice(0, 20);
}

/**
 * The private key a client offers among its WebSocket subprotocols, after "townsquare". It travels in a header
 * rather than the URL, which proxies are more likely to log.
 * @param header the Sec-WebSocket-Protocol request header, if any
 * @returns {?string} the key, or null when none is offered
 */
function offeredKey(header) {
  const offered = (header || "").split(",").map((protocol) => protocol.trim());
  if (!offered.includes(PROTOCOL)) return null;
  return offered.find((protocol) => KEY.test(protocol)) || null;
}

/**
 * Turn a parsed message into the text the relay sends on, with the sender as the relay knows them. Anything else
 * the sender appended is dropped, so a client can't claim to be someone else.
 * @param message [command, params]
 * @param from the sender's player id, or "host"
 * @returns {string} JSON of [command, params, from]
 */
function withSender([command, params], from) {
  return JSON.stringify([command, params, from]);
}

function noop() {}

// calculate latency on heartbeat
function heartbeat() {
  this.latency = Math.round((new Date().getTime() - this.pingStart) / 2);
  this.counter = 0;
  this.isAlive = true;
}

/**
 * Create the live session relay: an HTTP(S) server with the WebSocket server attached.
 * The caller starts it with server.listen(port).
 * @param tls { cert, key } to serve HTTPS, or null/undefined for plain HTTP (behind a TLS-terminating proxy)
 * @param pingInterval milliseconds between heartbeat pings
 * @param metricsToken shared secret that unlocks GET /metrics; without one, metrics are not served
 * @returns {{server: http.Server, wss: WebSocket.Server, register: client.Registry, channels: Object<string, WebSocket[]>, close: function}}
 */
function createServer({
  tls,
  pingInterval = PING_INTERVAL,
  metricsToken,
} = {}) {
  // Create a Registry which registers the metrics
  const register = new client.Registry();
  // Add a default label which is added to all metrics
  register.setDefaultLabels({
    app: "clocktower-online",
  });
  client.collectDefaultMetrics({ register });

  const server = tls ? https.createServer(tls) : http.createServer();
  const wss = new WebSocket.Server({
    server,
    verifyClient: (info) => isAllowedOrigin(info.origin),
    handleProtocols: (protocols) =>
      protocols.has(PROTOCOL) ? PROTOCOL : false,
  });

  // channels currently in use, by name; no prototype, so names like "constructor" are ordinary channels
  const channels = Object.create(null);

  // metrics, registered only in this server's registry
  const registers = [register];
  const metrics = {
    players_concurrent: new client.Gauge({
      name: "players_concurrent",
      help: "Concurrent Players",
      registers,
      collect() {
        this.set(wss.clients.size);
      },
    }),
    channels_concurrent: new client.Gauge({
      name: "channels_concurrent",
      help: "Concurrent Channels",
      registers,
      collect() {
        this.set(Object.keys(channels).length);
      },
    }),
    messages_incoming: new client.Counter({
      name: "messages_incoming",
      help: "Incoming messages",
      registers,
    }),
    messages_outgoing: new client.Counter({
      name: "messages_outgoing",
      help: "Outgoing messages",
      registers,
    }),
    connection_terminated_host: new client.Counter({
      name: "connection_terminated_host",
      help: "Terminated connection due to host already present",
      registers,
    }),
    connection_terminated_identity: new client.Counter({
      name: "connection_terminated_identity",
      help: "Terminated connection due to a missing or invalid player or host key",
      registers,
    }),
    connection_terminated_spam: new client.Counter({
      name: "connection_terminated_spam",
      help: "Terminated connection due to message spam",
      registers,
    }),
    connection_terminated_timeout: new client.Counter({
      name: "connection_terminated_timeout",
      help: "Terminated connection due to timeout",
      registers,
    }),
  };

  // a new client connects
  wss.on("connection", function connection(ws, req) {
    // url pattern: <server>/<channel>/<playerId|host>
    const url = req.url.toLocaleLowerCase().split("/");
    const requestedId = url.pop();
    ws.channel = url.pop();
    const key = offeredKey(req.headers["sec-websocket-protocol"]);
    // whether this connection proved it holds the session's host key
    let isProvenHost = false;
    if (requestedId === "host") {
      if (DERIVED_SESSION_ID.test(ws.channel)) {
        isProvenHost = !!key && sessionIdFor(key) === ws.channel;
        if (!isProvenHost) {
          console.log(ws.channel, "host without the session's key");
          ws.close(
            1000,
            "Only the storyteller who started this session can host it.",
          );
          metrics.connection_terminated_identity.inc();
          return;
        }
      }
      ws.playerId = "host";
    } else if (key) {
      ws.playerId = playerIdFor(key);
    } else if (
      ws.protocol === PROTOCOL ||
      DERIVED_PLAYER_ID.test(requestedId)
    ) {
      // a derived id without its key is someone else's identity; older clients without keys still use their own ids
      console.log(ws.channel, "player without a valid key");
      ws.close(
        1000,
        "Your player identity couldn't be verified. Please reload the page.",
      );
      metrics.connection_terminated_identity.inc();
      return;
    } else {
      ws.playerId = requestedId;
    }
    // check for another host on this channel
    const otherHosts =
      ws.playerId === "host" && channels[ws.channel]
        ? channels[ws.channel].filter(
            (client) =>
              client !== ws &&
              client.readyState === WebSocket.OPEN &&
              client.playerId === "host",
          )
        : [];
    if (otherHosts.length && isProvenHost) {
      // the storyteller is back, often before their dropped connection timed out, or opened the session elsewhere;
      // closing normally stops the other connection from reconnecting and taking the session back
      otherHosts.forEach((client) =>
        client.close(1000, "This session was opened in another window."),
      );
    } else if (otherHosts.length) {
      console.log(ws.channel, "duplicate host");
      ws.close(1000, `The channel "${ws.channel}" already has a host`);
      metrics.connection_terminated_host.inc();
      return;
    }
    ws.isAlive = true;
    ws.pingStart = new Date().getTime();
    ws.counter = 0;
    // add channel to list
    if (!channels[ws.channel]) {
      channels[ws.channel] = [];
    }
    channels[ws.channel].push(ws);
    ws.on("close", function leave() {
      const clients = channels[ws.channel];
      if (!clients) return;
      const index = clients.indexOf(ws);
      if (index !== -1) clients.splice(index, 1);
      if (!clients.length) delete channels[ws.channel];
    });
    // start ping pong
    ws.ping(noop);
    ws.on("pong", heartbeat);
    // handle message
    ws.on("message", function incoming(message) {
      // relayed as a string so it goes out as a text frame: browsers would get a Blob from a binary one
      const data = message.toString();
      // messages still arriving after the relay closed the connection (e.g. for spam) are dropped
      if (ws.readyState !== WebSocket.OPEN) return;
      metrics.messages_incoming.inc();
      // check rate limit (max 5msg/second)
      ws.counter++;
      if (ws.counter > (5 * pingInterval) / 1000) {
        console.log(ws.channel, "disconnecting user due to spam");
        ws.close(
          1000,
          "Your app seems to be malfunctioning, please clear your browser cache.",
        );
        metrics.connection_terminated_spam.inc();
        return;
      }
      let parsed;
      try {
        parsed = JSON.parse(data);
      } catch (e) {
        console.log("error parsing message JSON", e);
        return;
      }
      if (!Array.isArray(parsed)) return;
      const [command, params] = parsed;
      const messageType =
        typeof command === "string" ? command.toLocaleLowerCase() : "";
      switch (messageType) {
        case "ping":
          // ping messages will only be sent host -> all or all -> host
          channels[ws.channel].forEach(function each(client) {
            if (
              client !== ws &&
              client.readyState === WebSocket.OPEN &&
              (ws.playerId === "host" || client.playerId === "host")
            ) {
              const latency = String((client.latency || 0) + (ws.latency || 0));
              const filledIn = Array.isArray(params)
                ? params.map((param) => (param === "latency" ? latency : param))
                : params;
              client.send(withSender([command, filledIn], ws.playerId));
              metrics.messages_outgoing.inc();
            }
          });
          break;
        case "direct":
          // handle "direct" messages differently
          console.log(
            new Date(),
            wss.clients.size,
            ws.channel,
            ws.playerId,
            data,
          );
          if (!params || typeof params !== "object") break;
          channels[ws.channel].forEach(function each(client) {
            if (
              client !== ws &&
              client.readyState === WebSocket.OPEN &&
              Object.hasOwn(params, client.playerId) &&
              Array.isArray(params[client.playerId])
            ) {
              client.send(withSender(params[client.playerId], ws.playerId));
              metrics.messages_outgoing.inc();
            }
          });
          break;
        default:
          // all other messages
          console.log(
            new Date(),
            wss.clients.size,
            ws.channel,
            ws.playerId,
            data,
          );
          channels[ws.channel].forEach(function each(client) {
            if (client !== ws && client.readyState === WebSocket.OPEN) {
              client.send(withSender(parsed, ws.playerId));
              metrics.messages_outgoing.inc();
            }
          });
          break;
      }
    });
  });

  // start ping interval timer
  const interval = setInterval(function ping() {
    // ping each client
    wss.clients.forEach(function each(ws) {
      if (ws.isAlive === false) {
        metrics.connection_terminated_timeout.inc();
        return ws.terminate();
      }
      ws.isAlive = false;
      ws.pingStart = new Date().getTime();
      ws.ping(noop);
    });
    // clean up empty channels
    for (let channel in channels) {
      if (
        !channels[channel].length ||
        !channels[channel].some(
          (ws) =>
            ws &&
            (ws.readyState === WebSocket.OPEN ||
              ws.readyState === WebSocket.CONNECTING),
        )
      ) {
        delete channels[channel];
      }
    }
  }, pingInterval);

  // handle server shutdown
  wss.on("close", function close() {
    clearInterval(interval);
  });

  // plain HTTP requests: health checks for hosting platforms, and metrics when a token is configured
  server.on("request", (req, res) => {
    const { pathname } = new URL(req.url, "http://localhost");
    if (pathname === "/healthz") {
      res.setHeader("Content-Type", "text/plain");
      res.end("ok");
      return;
    }
    if (!metricsToken || pathname !== "/metrics") {
      res.statusCode = 404;
      res.end();
      return;
    }
    if (!hasMetricsToken(req.headers.authorization, metricsToken)) {
      res.statusCode = 401;
      res.setHeader("WWW-Authenticate", "Bearer");
      res.end();
      return;
    }
    res.setHeader("Content-Type", register.contentType);
    register.metrics().then((out) => res.end(out));
  });

  /**
   * Stop the relay: disconnect all clients and stop listening.
   * @returns {Promise<void>} resolves when the HTTP server has closed
   */
  function close() {
    clearInterval(interval);
    wss.clients.forEach((ws) => ws.terminate());
    wss.close();
    return new Promise((resolve) => server.close(() => resolve()));
  }

  return { server, wss, register, channels, close };
}

module.exports = {
  createServer,
  isAllowedOrigin,
  hasMetricsToken,
  playerIdFor,
  sessionIdFor,
};
