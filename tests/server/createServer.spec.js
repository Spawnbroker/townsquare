// @vitest-environment node
import { createRequire } from "module";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// the server is CommonJS, so load it (and the ws client) through Node's require
const require = createRequire(import.meta.url);
const { createServer, isAllowedOrigin } = require("../../server/createServer");
const WebSocket = require("ws");

const ALLOWED_ORIGIN = "http://localhost";

describe("createServer", () => {
  let relay;
  let baseUrl;
  let clients;

  beforeEach(async () => {
    // the relay logs every message; keep the test output readable
    vi.spyOn(console, "log").mockImplementation(() => {});
    relay = createServer({ tls: null });
    await new Promise((resolve) => relay.server.listen(0, resolve));
    baseUrl = `ws://localhost:${relay.server.address().port}`;
    clients = [];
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

  const nextMessage = (ws) =>
    new Promise((resolve) => ws.once("message", (data) => resolve(data)));

  const nextClose = (ws) =>
    new Promise((resolve) =>
      ws.once("close", (code, reason) => resolve({ code, reason })),
    );

  it("answers health checks over plain HTTP", async () => {
    const response = await fetch(
      `http://localhost:${relay.server.address().port}/healthz`,
    );
    expect(response.status).toBe(200);
    expect(await response.text()).toBe("ok");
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

  it("does not relay messages to another channel", async () => {
    const host = await connect("/game1/host");
    const playerInGame1 = await connect("/game1/player1");
    const playerInGame2 = await connect("/game2/player2");
    const otherMessages = [];
    playerInGame2.on("message", (data) => otherMessages.push(data));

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
