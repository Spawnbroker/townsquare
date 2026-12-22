// @vitest-environment node
import http from "http";
import https from "https";
import { createRequire } from "module";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const require = createRequire(import.meta.url);
const {
  createServer,
  isAllowedOrigin,
  hasMetricsToken,
} = require("../../server/createServer");

const serverRequire = createRequire(
  new URL("../../server/package.json", import.meta.url),
);
const WebSocket = serverRequire("ws");

const ALLOWED_ORIGIN = "http://localhost";
const TOKEN = "test-metrics-token";

describe("createServer", () => {
  let relay;
  let baseUrl;
  let clients;

  /**
   * Start a relay on a free port, replacing the current one.
   * @param options passed to createServer
   */
  const start = async (options = {}) => {
    if (relay) await relay.close();
    relay = createServer({ tls: null, ...options });
    await new Promise((resolve) => relay.server.listen(0, resolve));
    baseUrl = `ws://localhost:${relay.server.address().port}`;
  };

  beforeEach(async () => {
    // the relay logs every message; keep the test output readable
    vi.spyOn(console, "log").mockImplementation(() => {});
    relay = null;
    clients = [];
    await start();
  });

  afterEach(async () => {
    clients.forEach((ws) => ws.terminate());
    await relay.close();
    vi.restoreAllMocks();
  });

  /**
   * Open a WebSocket to the relay.
   * @param path /<channel>/<playerId|host>
   * @param origin the page origin the browser would send
   * @returns {WebSocket}
   */
  const open = (path, origin = ALLOWED_ORIGIN) => {
    const ws = new WebSocket(baseUrl + path, { origin });
    clients.push(ws);
    return ws;
  };

  const connect = (path) =>
    new Promise((resolve, reject) => {
      const ws = open(path);
      ws.once("open", () => resolve(ws));
      ws.once("error", reject);
    });

  // browsers expect text frames, so only those become strings: a binary frame stays a Buffer and fails comparisons
  const text = (data, isBinary) => (isBinary ? data : data.toString());

  const nextMessage = (ws) =>
    new Promise((resolve) =>
      ws.once("message", (data, isBinary) => resolve(text(data, isBinary))),
    );

  const nextClose = (ws) =>
    new Promise((resolve) =>
      ws.once("close", (code, reason) => resolve({ code, reason })),
    );

  /**
   * Send a plain HTTP GET to the relay.
   * @param path e.g. /metrics
   * @param headers request headers
   * @returns {Promise<Response>}
   */
  const get = (path, headers = {}) =>
    fetch(`http://localhost:${relay.server.address().port}${path}`, {
      headers,
    });

  it("answers health checks over plain HTTP", async () => {
    const response = await get("/healthz");
    expect(response.status).toBe(200);
    expect(await response.text()).toBe("ok");
  });

  describe("without a metrics token", () => {
    it.each(["/metrics", "/", "/anything"])(
      "answers %s with 404",
      async (path) => {
        const response = await get(path, {
          Authorization: `Bearer ${TOKEN}`,
        });
        expect(response.status).toBe(404);
        expect(await response.text()).toBe("");
      },
    );
  });

  describe("with a metrics token", () => {
    beforeEach(() => start({ metricsToken: TOKEN }));

    it("serves metrics at /metrics for the right token", async () => {
      const response = await get("/metrics", {
        Authorization: `Bearer ${TOKEN}`,
      });
      expect(response.status).toBe(200);
      expect(response.headers.get("content-type")).toContain("text/plain");
      expect(await response.text()).toContain("players_concurrent");
    });

    it("ignores a query string", async () => {
      const response = await get("/metrics?format=text", {
        Authorization: `Bearer ${TOKEN}`,
      });
      expect(response.status).toBe(200);
    });

    it.each([
      ["no Authorization header", {}],
      ["a wrong token", { Authorization: "Bearer wrong-token" }],
      ["the token without Bearer", { Authorization: TOKEN }],
      ["the token as basic auth", { Authorization: `Basic ${TOKEN}` }],
    ])("answers 401 to %s", async (_, headers) => {
      const response = await get("/metrics", headers);
      expect(response.status).toBe(401);
      expect(response.headers.get("www-authenticate")).toBe("Bearer");
      expect(await response.text()).toBe("");
    });

    it("answers other paths with 404", async () => {
      const response = await get("/", { Authorization: `Bearer ${TOKEN}` });
      expect(response.status).toBe(404);
    });

    it("still answers health checks without a token", async () => {
      const response = await get("/healthz");
      expect(response.status).toBe(200);
      expect(await response.text()).toBe("ok");
    });

    it.each([
      "process_cpu_seconds_total",
      "process_resident_memory_bytes",
      "nodejs_heap_size_used_bytes",
      "nodejs_eventloop_lag_p99_seconds",
    ])("reports the process metric %s", async (name) => {
      const response = await get("/metrics", {
        Authorization: `Bearer ${TOKEN}`,
      });
      expect(await response.text()).toMatch(
        new RegExp(`^${name}\\{app="clocktower-online"\\} \\S+$`, "m"),
      );
    });

    it("counts players and channels without naming channels", async () => {
      await connect("/secret-game-name/host");
      await connect("/secret-game-name/player1");
      const response = await get("/metrics", {
        Authorization: `Bearer ${TOKEN}`,
      });
      const body = await response.text();
      expect(body).toMatch(/^players_concurrent\{[^}]*\} 2$/m);
      expect(body).toMatch(/^channels_concurrent\{[^}]*\} 1$/m);
      expect(body).not.toContain("secret-game-name");
      expect(body).not.toContain("channel_players");
    });
  });

  it("relays messages from the host to a player", async () => {
    const host = await connect("/game1/host");
    const player = await connect("/game1/player1");
    const received = nextMessage(player);
    const message = JSON.stringify(["isNight", true]);
    host.send(message);
    expect(await received).toBe(message);
  });

  it("relays messages from a player to the host", async () => {
    const host = await connect("/game1/host");
    const player = await connect("/game1/player1");
    const received = nextMessage(host);
    const message = JSON.stringify(["vote", [0, true]]);
    player.send(message);
    expect(await received).toBe(message);
  });

  it("relays messages as text, which browsers receive as strings", async () => {
    const host = await connect("/game1/host");
    const player = await connect("/game1/player1");
    const received = new Promise((resolve) =>
      player.once("message", (data, isBinary) => resolve(isBinary)),
    );
    host.send(JSON.stringify(["isNight", true]));
    expect(await received).toBe(false);
  });

  it("does not relay messages to another channel", async () => {
    const host = await connect("/game1/host");
    const playerInGame1 = await connect("/game1/player1");
    const playerInGame2 = await connect("/game2/player2");
    const otherMessages = [];
    playerInGame2.on("message", (data, isBinary) =>
      otherMessages.push(text(data, isBinary)),
    );

    const received = nextMessage(playerInGame1);
    host.send(JSON.stringify(["isNight", true]));
    await received;
    // give a stray message time to arrive before checking
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(otherMessages).toEqual([]);
  });

  it("rejects a second host on the same channel", async () => {
    await connect("/game1/host");
    const secondHost = open("/game1/host");
    const { code, reason } = await nextClose(secondHost);
    expect(code).toBe(1000);
    expect(String(reason)).toContain("already has a host");
  });

  describe("channels", () => {
    /**
     * The player ids of the sockets the relay has in a channel.
     * @param channel channel name
     * @returns {?string[]} null when the channel doesn't exist
     */
    const playersIn = (channel) =>
      Object.hasOwn(relay.channels, channel)
        ? relay.channels[channel].map((ws) => ws.playerId)
        : null;

    it("removes a player who disconnects", async () => {
      await connect("/game1/host");
      const player = await connect("/game1/player1");
      expect(playersIn("game1")).toEqual(["host", "player1"]);
      player.close();
      await vi.waitFor(() => expect(playersIn("game1")).toEqual(["host"]));
    });

    it("adds a player who reconnects once, and relays to them", async () => {
      const host = await connect("/game1/host");
      (await connect("/game1/player1")).close();
      await vi.waitFor(() => expect(playersIn("game1")).toEqual(["host"]));

      const player = await connect("/game1/player1");
      expect(playersIn("game1")).toEqual(["host", "player1"]);
      const received = nextMessage(player);
      const message = JSON.stringify(["isNight", true]);
      host.send(message);
      expect(await received).toBe(message);
    });

    it("removes a terminated connection", async () => {
      await connect("/game1/host");
      const player = await connect("/game1/player1");
      player.terminate();
      await vi.waitFor(() => expect(playersIn("game1")).toEqual(["host"]));
    });

    it("deletes the channel when the last client leaves", async () => {
      const host = await connect("/game1/host");
      const player = await connect("/game1/player1");
      player.close();
      host.close();
      await vi.waitFor(() => expect(playersIn("game1")).toBeNull());
    });

    it("keeps other channels when one is deleted", async () => {
      const host1 = await connect("/game1/host");
      await connect("/game2/host");
      host1.close();
      await vi.waitFor(() => expect(playersIn("game1")).toBeNull());
      expect(playersIn("game2")).toEqual(["host"]);
    });

    it("lets a new host take over a channel after the host leaves", async () => {
      const host = await connect("/game1/host");
      await connect("/game1/player1");
      host.close();
      await vi.waitFor(() => expect(playersIn("game1")).toEqual(["player1"]));
      await connect("/game1/host");
      expect(playersIn("game1")).toEqual(["player1", "host"]);
    });

    it.each(["constructor", "__proto__"])(
      "treats %s as an ordinary channel name",
      async (name) => {
        const host = await connect(`/${name}/host`);
        const player = await connect(`/${name}/player1`);
        expect(playersIn(name)).toEqual(["host", "player1"]);

        const received = nextMessage(player);
        const message = JSON.stringify(["isNight", true]);
        host.send(message);
        expect(await received).toBe(message);

        player.close();
        host.close();
        await vi.waitFor(() => expect(playersIn(name)).toBeNull());
        const health = await get("/healthz");
        expect(await health.text()).toBe("ok");
      },
    );

    it("rejects a second host on a channel named constructor", async () => {
      await connect("/constructor/host");
      const { reason } = await nextClose(open("/constructor/host"));
      expect(String(reason)).toContain("already has a host");
    });

    it("never adds a rejected second host", async () => {
      await connect("/game1/host");
      const secondHost = open("/game1/host");
      await nextClose(secondHost);
      expect(playersIn("game1")).toEqual(["host"]);
    });
  });

  it("refuses connections from pages on other origins", async () => {
    const ws = open("/game1/player1", "https://evil.example");
    const error = await new Promise((resolve) => ws.once("error", resolve));
    expect(error.message).toContain("401");
  });

  it("accepts connections from letsrerack.com", async () => {
    const ws = open("/game1/player1", "https://letsrerack.com");
    await new Promise((resolve, reject) => {
      ws.once("open", resolve);
      ws.once("error", reject);
    });
  });

  it("serves HTTPS when given TLS settings, and plain HTTP without", async () => {
    expect(relay.server).toBeInstanceOf(http.Server);
    expect(relay.server).not.toBeInstanceOf(https.Server);
    const secure = createServer({ tls: {} });
    try {
      expect(secure.server).toBeInstanceOf(https.Server);
    } finally {
      await secure.close();
    }
  });

  it("ignores the case of the channel and player id", async () => {
    await connect("/game1/host");
    const { reason } = await nextClose(open("/Game1/HOST"));
    expect(String(reason)).toContain("already has a host");
  });

  describe("routing messages", () => {
    /**
     * Collect every message a socket receives from now on.
     * @param ws socket
     * @returns {string[]}
     */
    const collect = (ws) => {
      const messages = [];
      ws.on("message", (data, isBinary) => messages.push(text(data, isBinary)));
      return messages;
    };

    // give a stray message time to arrive before checking that none did
    const settle = () => new Promise((resolve) => setTimeout(resolve, 50));

    it("sends other messages to everyone else in the channel, not back to the sender", async () => {
      const host = await connect("/game1/host");
      const sender = await connect("/game1/player1");
      const other = await connect("/game1/player2");
      const echoes = collect(sender);
      const toHost = nextMessage(host);
      const toOther = nextMessage(other);
      const message = JSON.stringify(["vote", [1, true, false]]);
      sender.send(message);
      expect(await toHost).toBe(message);
      expect(await toOther).toBe(message);
      await settle();
      expect(echoes).toEqual([]);
    });

    it("sends the host's pings to every player, with the latency filled in", async () => {
      const host = await connect("/game1/host");
      const player1 = await connect("/game1/player1");
      const player2 = await connect("/game1/player2");
      const echoes = collect(host);
      const received = [nextMessage(player1), nextMessage(player2)];
      host.send(JSON.stringify(["ping", [2, "latency"]]));
      for (const message of await Promise.all(received)) {
        expect(message).toMatch(/^\["ping",\[2,"\d+"\]\]$/);
      }
      await settle();
      expect(echoes).toEqual([]);
    });

    it("sends a player's pings only to the host", async () => {
      const host = await connect("/game1/host");
      const player1 = await connect("/game1/player1");
      const player2 = await connect("/game1/player2");
      const toOtherPlayer = collect(player2);
      const toHost = nextMessage(host);
      player1.send(JSON.stringify(["ping", ["player1", "latency"]]));
      expect(await toHost).toMatch(/^\["ping",\["player1","\d+"\]\]$/);
      await settle();
      expect(toOtherPlayer).toEqual([]);
    });

    it("delivers each part of a direct message only to the player it names", async () => {
      const host = await connect("/game1/host");
      const player1 = await connect("/game1/player1");
      const player2 = await connect("/game1/player2");
      const player3 = await connect("/game1/player3");
      const toPlayer3 = collect(player3);
      const received = [nextMessage(player1), nextMessage(player2)];
      host.send(
        JSON.stringify([
          "direct",
          {
            player1: ["player", { index: 0, property: "role", value: "imp" }],
            player2: ["player", { index: 1, property: "role", value: "chef" }],
          },
        ]),
      );
      expect(await Promise.all(received)).toEqual([
        JSON.stringify([
          "player",
          { index: 0, property: "role", value: "imp" },
        ]),
        JSON.stringify([
          "player",
          { index: 1, property: "role", value: "chef" },
        ]),
      ]);
      await settle();
      expect(toPlayer3).toEqual([]);
    });

    it("delivers a player's direct message to the host", async () => {
      const host = await connect("/game1/host");
      const player = await connect("/game1/player1");
      const received = nextMessage(host);
      player.send(
        JSON.stringify(["direct", { host: ["getGamestate", "player1"] }]),
      );
      expect(await received).toBe(JSON.stringify(["getGamestate", "player1"]));
    });

    it("drops a direct message that isn't valid JSON, and keeps the connection", async () => {
      const host = await connect("/game1/host");
      const player = await connect("/game1/player1");
      const toPlayer = collect(player);
      host.send('["direct",{not json');
      await settle();
      expect(toPlayer).toEqual([]);
      expect(console.log).toHaveBeenCalledWith(
        "error parsing direct message JSON",
        expect.any(SyntaxError),
      );
      const received = nextMessage(player);
      host.send(JSON.stringify(["isNight", true]));
      expect(await received).toBe(JSON.stringify(["isNight", true]));
    });
  });

  describe("limits", () => {
    /**
     * Read one counter or gauge from /metrics.
     * @param name metric name
     * @returns {Promise<number>}
     */
    const metric = async (name) => {
      const response = await get("/metrics", {
        Authorization: `Bearer ${TOKEN}`,
      });
      const match = (await response.text()).match(
        new RegExp(`^${name}\\{[^}]*\\} (\\S+)$`, "m"),
      );
      return Number(match[1]);
    };

    const playersIn = (channel) =>
      Object.hasOwn(relay.channels, channel)
        ? relay.channels[channel].map((ws) => ws.playerId)
        : null;

    it("disconnects a client that sends more than 5 messages a second", async () => {
      // with a 1 second ping interval the limit is 5 messages between heartbeats
      await start({ metricsToken: TOKEN, pingInterval: 1000 });
      await connect("/game1/host");
      const player = await connect("/game1/player1");
      const closed = nextClose(player);
      for (let i = 0; i < 20; i++) {
        player.send(JSON.stringify(["vote", [1, true, false]]));
      }
      const { code, reason } = await closed;
      expect(code).toBe(1000);
      expect(String(reason)).toBe(
        "Your app seems to be malfunctioning, please clear your browser cache.",
      );
      expect(await metric("connection_terminated_spam")).toBe(1);
      expect(
        console.log.mock.calls.filter(
          ([, text]) => text === "disconnecting user due to spam",
        ),
      ).toHaveLength(1);
    });

    it("counts a rejected second host", async () => {
      await start({ metricsToken: TOKEN });
      await connect("/game1/host");
      await nextClose(open("/game1/host"));
      expect(await metric("connection_terminated_host")).toBe(1);
    });

    it("keeps clients that answer its pings", async () => {
      await start({ pingInterval: 20 });
      await connect("/game1/host");
      await connect("/game1/player1");
      await new Promise((resolve) => setTimeout(resolve, 200));
      expect(playersIn("game1")).toEqual(["host", "player1"]);
    });

    // A frozen browser tab stops answering pings. Pausing the test client's socket stops it reading the relay's pings,
    // so it never answers them.
    const freeze = (ws) => ws._socket.pause();

    it("disconnects a client that stops answering its pings", async () => {
      await start({ metricsToken: TOKEN, pingInterval: 20 });
      await connect("/game1/host");
      const player = await connect("/game1/player1");
      freeze(player);
      await vi.waitFor(() => expect(playersIn("game1")).toEqual(["host"]));
      expect(await metric("connection_terminated_timeout")).toBe(1);
    });

    it("forgets a channel whose only client stops answering", async () => {
      await start({ pingInterval: 20 });
      freeze(await connect("/game1/host"));
      await vi.waitFor(() => expect(playersIn("game1")).toBeNull());
      const health = await get("/healthz");
      expect(await health.text()).toBe("ok");
    });
  });
});

describe("hasMetricsToken", () => {
  it("accepts the token as a bearer token", () => {
    expect(hasMetricsToken(`Bearer ${TOKEN}`, TOKEN)).toBe(true);
  });

  it.each([
    undefined,
    "",
    "Bearer ",
    "Bearer wrong-token",
    `Bearer ${TOKEN}x`,
    `Bearer ${TOKEN.slice(0, -1)}`,
    `bearer${TOKEN}`,
    `Basic ${TOKEN}`,
    TOKEN,
  ])("rejects %s", (authorization) => {
    expect(hasMetricsToken(authorization, TOKEN)).toBe(false);
  });
});

describe("isAllowedOrigin", () => {
  it.each([
    "https://letsrerack.com",
    "https://www.letsrerack.com",
    "http://localhost",
    "http://localhost:8080",
  ])("accepts %s", (origin) => {
    expect(isAllowedOrigin(origin)).toBe(true);
  });

  it.each([
    // lookalikes
    "https://letsrerack.com.evil.net",
    "https://notletsrerack.com",
    "http://localhost.example.com",
    // GitHub Pages sites, including our old one
    "https://spawnbroker.github.io",
    "https://evil.github.io",
    // letsrerack.com only over HTTPS, without a port or other subdomains
    "http://letsrerack.com",
    "https://letsrerack.com:8443",
    "https://live.letsrerack.com",
    // a port must be digits only
    "http://localhost:8080.evil.net",
    "https://evil.example",
    "null",
    "",
    undefined,
  ])("rejects %s", (origin) => {
    expect(isAllowedOrigin(origin)).toBe(false);
  });
});
