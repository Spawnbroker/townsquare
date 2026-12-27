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
  playerIdFor,
  sessionIdFor,
} = require("../../server/createServer");

const serverRequire = createRequire(
  new URL("../../server/package.json", import.meta.url),
);
const WebSocket = serverRequire("ws");

const ALLOWED_ORIGIN = "http://localhost";
const TOKEN = "test-metrics-token";

// private player keys and the public ids derived from them (the same pairs are in tests/unit/store/identity.spec.js)
const KEY_A = "0".repeat(64);
const ID_A = "60e05bd1b195af2f94112fa7197a5c88";
const KEY_B = "1".repeat(64);
const ID_B = "3138bb9bc78df27c473ecfd1410f7bd4";

// private host keys and the session ids derived from them (the same pairs are in tests/unit/store/identity.spec.js)
const HOST_KEY = "2".repeat(64);
const SESSION = "2c0980abfb3e1ca8a252";
const OTHER_HOST_KEY = "3".repeat(64);
const OTHER_SESSION = "778a51aef384a6365f10";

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
   * @param protocols WebSocket subprotocols to offer, e.g. ["townsquare", key]
   * @returns {WebSocket}
   */
  const open = (path, origin = ALLOWED_ORIGIN, protocols = []) => {
    const ws = new WebSocket(baseUrl + path, protocols, { origin });
    clients.push(ws);
    return ws;
  };

  const connect = (path, protocols) =>
    new Promise((resolve, reject) => {
      const ws = open(path, ALLOWED_ORIGIN, protocols);
      ws.once("open", () => resolve(ws));
      ws.once("error", reject);
    });

  // connect as a player with a private key, the way the app does
  const connectWithKey = (channel, key) =>
    connect(`/${channel}/${playerIdFor(key)}`, ["townsquare", key]);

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

  it("relays messages from the host to a player, naming the host as the sender", async () => {
    const host = await connect("/game1/host");
    const player = await connect("/game1/player1");
    const received = nextMessage(player);
    host.send(JSON.stringify(["isNight", true]));
    expect(await received).toBe(JSON.stringify(["isNight", true, "host"]));
  });

  it("relays messages from a player to the host, naming the player as the sender", async () => {
    const host = await connect("/game1/host");
    const player = await connect("/game1/player1");
    const received = nextMessage(host);
    player.send(JSON.stringify(["vote", [0, true]]));
    expect(await received).toBe(JSON.stringify(["vote", [0, true], "player1"]));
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
      host.send(JSON.stringify(["isNight", true]));
      expect(await received).toBe(JSON.stringify(["isNight", true, "host"]));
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
        host.send(JSON.stringify(["isNight", true]));
        expect(await received).toBe(JSON.stringify(["isNight", true, "host"]));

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
      sender.send(JSON.stringify(["vote", [1, true]]));
      const relayed = JSON.stringify(["vote", [1, true], "player1"]);
      expect(await toHost).toBe(relayed);
      expect(await toOther).toBe(relayed);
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
        expect(message).toMatch(/^\["ping",\[2,"\d+"\],"host"\]$/);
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
      expect(await toHost).toMatch(
        /^\["ping",\["player1","\d+"\],"player1"\]$/,
      );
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
          "host",
        ]),
        JSON.stringify([
          "player",
          { index: 1, property: "role", value: "chef" },
          "host",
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
      expect(await received).toBe(
        JSON.stringify(["getGamestate", "player1", "player1"]),
      );
    });

    it("skips direct message parts that aren't for a connected player", async () => {
      const host = await connect("/game1/host");
      // a name every object has, but which no direct message here addresses
      const player = await connect("/game1/constructor");
      const toPlayer = collect(player);
      host.send(JSON.stringify(["direct", { player2: ["isNight", true] }]));
      await settle();
      expect(toPlayer).toEqual([]);
    });

    it.each([
      ["isn't valid JSON", '["direct",{not json'],
      ["isn't a list", JSON.stringify({ command: "isNight" })],
    ])(
      "drops a message that %s, and keeps the connection",
      async (_, message) => {
        const host = await connect("/game1/host");
        const player = await connect("/game1/player1");
        const toPlayer = collect(player);
        host.send(message);
        await settle();
        expect(toPlayer).toEqual([]);
        const received = nextMessage(player);
        host.send(JSON.stringify(["isNight", true]));
        expect(await received).toBe(JSON.stringify(["isNight", true, "host"]));
      },
    );

    it("logs a message that isn't valid JSON", async () => {
      const host = await connect("/game1/host");
      host.send("not json");
      await vi.waitFor(() =>
        expect(console.log).toHaveBeenCalledWith(
          "error parsing message JSON",
          expect.any(SyntaxError),
        ),
      );
    });

    it("replaces a sender the client names itself", async () => {
      const host = await connect("/game1/host");
      const player = await connect("/game1/player1");
      const received = nextMessage(host);
      player.send(JSON.stringify(["vote", [0, true], "host", "extra"]));
      expect(await received).toBe(
        JSON.stringify(["vote", [0, true], "player1"]),
      );
    });
  });

  describe("player identity", () => {
    it("knows a player with a key by the id derived from it", async () => {
      const host = await connect("/game1/host");
      const player = await connectWithKey("game1", KEY_A);
      const toHost = nextMessage(host);
      player.send(JSON.stringify(["claim", [0, ID_A]]));
      expect(await toHost).toBe(JSON.stringify(["claim", [0, ID_A], ID_A]));
    });

    it("uses the derived id, whatever id the address names", async () => {
      const host = await connect("/game1/host");
      const player = await connect(`/game1/${ID_B}`, ["townsquare", KEY_A]);
      const toHost = nextMessage(host);
      player.send(JSON.stringify(["ping", [ID_B, "latency"]]));
      expect(JSON.parse(await toHost)[2]).toBe(ID_A);
    });

    it("delivers direct messages to a player with a key, and only to them", async () => {
      const host = await connect("/game1/host");
      const playerA = await connectWithKey("game1", KEY_A);
      const playerB = await connectWithKey("game1", KEY_B);
      const toB = [];
      playerB.on("message", (data, isBinary) => toB.push(text(data, isBinary)));
      const toA = nextMessage(playerA);
      host.send(JSON.stringify(["direct", { [ID_A]: ["isNight", true] }]));
      expect(await toA).toBe(JSON.stringify(["isNight", true, "host"]));
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(toB).toEqual([]);
    });

    it("agrees on the protocol, so browsers accept the connection", async () => {
      const player = await connectWithKey("game1", KEY_A);
      expect(player.protocol).toBe("townsquare");
    });

    it("still accepts players from older versions of the app, by the id they name", async () => {
      const host = await connect("/game1/host");
      const player = await connect("/game1/abc123xyz9");
      const toHost = nextMessage(host);
      player.send(JSON.stringify(["vote", [0, true]]));
      expect(JSON.parse(await toHost)[2]).toBe("abc123xyz9");
    });

    it.each([
      ["names a derived id without its key", `/game1/${ID_A}`, []],
      ["offers the protocol without a key", "/game1/player1", ["townsquare"]],
      ["offers a malformed key", "/game1/player1", ["townsquare", "not-a-key"]],
    ])(
      "refuses a player who %s, so nobody can take another's identity",
      async (_, path, protocols) => {
        await start({ metricsToken: TOKEN });
        const ws = open(path, ALLOWED_ORIGIN, protocols);
        const { code, reason } = await nextClose(ws);
        expect(code).toBe(1000);
        expect(String(reason)).toContain("couldn't be verified");
        expect(relay.channels.game1).toBeUndefined();
        const response = await get("/metrics", {
          Authorization: `Bearer ${TOKEN}`,
        });
        expect(await response.text()).toMatch(
          /^connection_terminated_identity\{[^}]*\} 1$/m,
        );
      },
    );

    it("doesn't let a key's player receive what is sent to another id", async () => {
      // the attack this guards against: connecting as someone else's public id to read their private messages
      const host = await connect("/game1/host");
      const victim = await connectWithKey("game1", KEY_A);
      const attacker = await connect(`/game1/player1`, ["townsquare", KEY_B]);
      const toAttacker = [];
      attacker.on("message", (data, isBinary) =>
        toAttacker.push(text(data, isBinary)),
      );
      const toVictim = nextMessage(victim);
      host.send(
        JSON.stringify(["direct", { [ID_A]: ["player", { value: "imp" }] }]),
      );
      await toVictim;
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(toAttacker).toEqual([]);
    });
  });

  describe("session hosts", () => {
    const connectHost = (key = HOST_KEY, session = SESSION) =>
      connect(`/${session}/host`, ["townsquare", key]);

    it("lets the storyteller host the session their key belongs to", async () => {
      const host = await connectHost();
      const player = await connectWithKey(SESSION, KEY_A);
      const received = nextMessage(player);
      host.send(JSON.stringify(["isNight", true]));
      expect(await received).toBe(JSON.stringify(["isNight", true, "host"]));
    });

    it.each([
      ["without a key", []],
      ["with another session's key", ["townsquare", OTHER_HOST_KEY]],
      ["with a player key", ["townsquare", KEY_A]],
    ])(
      "refuses a host %s, so nobody can take over the session",
      async (_, protocols) => {
        await start({ metricsToken: TOKEN });
        const ws = open(`/${SESSION}/host`, ALLOWED_ORIGIN, protocols);
        const { code, reason } = await nextClose(ws);
        expect(code).toBe(1000);
        expect(String(reason)).toBe(
          "Only the storyteller who started this session can host it.",
        );
        expect(relay.channels[SESSION]).toBeUndefined();
        const response = await get("/metrics", {
          Authorization: `Bearer ${TOKEN}`,
        });
        expect(await response.text()).toMatch(
          /^connection_terminated_identity\{[^}]*\} 1$/m,
        );
      },
    );

    it("keeps the session for its storyteller while they are away", async () => {
      const host = await connectHost();
      const player = await connectWithKey(SESSION, KEY_A);
      host.close();
      await vi.waitFor(() =>
        expect(relay.channels[SESSION].map((ws) => ws.playerId)).toEqual([
          ID_A,
        ]),
      );
      await nextClose(open(`/${SESSION}/host`));

      const returned = await connectHost();
      const received = nextMessage(player);
      returned.send(JSON.stringify(["isNight", false]));
      expect(await received).toBe(JSON.stringify(["isNight", false, "host"]));
    });

    it("lets the storyteller back in before their dropped connection times out, closing the old one", async () => {
      const oldHost = await connectHost();
      const player = await connectWithKey(SESSION, KEY_A);
      const oldClosed = nextClose(oldHost);
      const newHost = await connectHost();
      const { code, reason } = await oldClosed;
      expect(code).toBe(1000);
      expect(String(reason)).toBe("This session was opened in another window.");

      const received = nextMessage(newHost);
      player.send(JSON.stringify(["vote", [0, true]]));
      expect(await received).toBe(JSON.stringify(["vote", [0, true], ID_A]));
    });

    it("lets players join without being the host", async () => {
      await connectHost();
      const player = await connectWithKey(SESSION, KEY_A);
      expect(player.readyState).toBe(WebSocket.OPEN);
      expect(relay.channels[SESSION].map((ws) => ws.playerId)).toEqual([
        "host",
        ID_A,
      ]);
    });

    it("needs nothing remembered, so the storyteller can host again after a restart", async () => {
      await connectHost();
      await start();
      await connectHost();
      await nextClose(open(`/${SESSION}/host`));
      expect(relay.channels[SESSION].map((ws) => ws.playerId)).toEqual([
        "host",
      ]);
    });

    it("keeps each host key to its own session", async () => {
      await connectHost(OTHER_HOST_KEY, OTHER_SESSION);
      await connectHost();
      expect(Object.keys(relay.channels).sort()).toEqual(
        [OTHER_SESSION, SESSION].sort(),
      );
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
        player.send(JSON.stringify(["vote", [1, true]]));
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

describe("playerIdFor", () => {
  it.each([
    [KEY_A, ID_A],
    [KEY_B, ID_B],
  ])("derives the public id from the key %s", (key, id) => {
    expect(playerIdFor(key)).toBe(id);
  });
});

describe("sessionIdFor", () => {
  it.each([
    [HOST_KEY, SESSION],
    [OTHER_HOST_KEY, OTHER_SESSION],
  ])("derives the session id from the host key %s", (key, id) => {
    expect(sessionIdFor(key)).toBe(id);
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
