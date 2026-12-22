const crypto = require("crypto");
const http = require("http");
const https = require("https");
const WebSocket = require("ws");
const client = require("prom-client");

const PING_INTERVAL = 30000; // 30 seconds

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
    // url pattern: clocktower.online/<channel>/<playerId|host>
    const url = req.url.toLocaleLowerCase().split("/");
    ws.playerId = url.pop();
    ws.channel = url.pop();
    // check for another host on this channel
    if (
      ws.playerId === "host" &&
      channels[ws.channel] &&
      channels[ws.channel].some(
        (client) =>
          client !== ws &&
          client.readyState === WebSocket.OPEN &&
          client.playerId === "host",
      )
    ) {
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
      const messageType = data
        .toLocaleLowerCase()
        .substr(1)
        .split(",", 1)
        .pop();
      switch (messageType) {
        case '"ping"':
          // ping messages will only be sent host -> all or all -> host
          channels[ws.channel].forEach(function each(client) {
            if (
              client !== ws &&
              client.readyState === WebSocket.OPEN &&
              (ws.playerId === "host" || client.playerId === "host")
            ) {
              client.send(
                data.replace(
                  /latency/,
                  (client.latency || 0) + (ws.latency || 0),
                ),
              );
              metrics.messages_outgoing.inc();
            }
          });
          break;
        case '"direct"':
          // handle "direct" messages differently
          console.log(
            new Date(),
            wss.clients.size,
            ws.channel,
            ws.playerId,
            data,
          );
          try {
            const dataToPlayer = JSON.parse(data)[1];
            channels[ws.channel].forEach(function each(client) {
              if (
                client !== ws &&
                client.readyState === WebSocket.OPEN &&
                dataToPlayer[client.playerId]
              ) {
                client.send(JSON.stringify(dataToPlayer[client.playerId]));
                metrics.messages_outgoing.inc();
              }
            });
          } catch (e) {
            console.log("error parsing direct message JSON", e);
          }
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
              client.send(data);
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

module.exports = { createServer, isAllowedOrigin, hasMetricsToken };
