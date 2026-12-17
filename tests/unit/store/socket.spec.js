import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getServerUrl, LiveSession } from "../../../src/store/socket";

// A minimal stand-in for the Vuex store: enough state for LiveSession, and a spy for commits.
const createFakeStore = () => ({
  state: {
    session: { sessionId: "", playerId: "player1", isSpectator: false },
    players: { players: [] },
  },
  commit: vi.fn(),
});

const message = (command, params) => ({
  data: JSON.stringify([command, params]),
});

// Records the URL of every socket LiveSession opens, without connecting anywhere.
let openedUrls = [];
class FakeWebSocket {
  constructor(url) {
    this.url = url;
    openedUrls.push(url);
  }

  addEventListener() {}

  close() {}
}

describe("getServerUrl", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("returns the configured URL", () => {
    expect(getServerUrl({ VUE_APP_WSS_URL: "wss://example.test/" })).toBe(
      "wss://example.test/",
    );
  });

  it("adds a missing trailing slash", () => {
    expect(getServerUrl({ VUE_APP_WSS_URL: "wss://example.test:8080" })).toBe(
      "wss://example.test:8080/",
    );
  });

  it("trims whitespace", () => {
    expect(getServerUrl({ VUE_APP_WSS_URL: "  ws://localhost:8081/ " })).toBe(
      "ws://localhost:8081/",
    );
  });

  it.each([[{}], [{ VUE_APP_WSS_URL: "" }], [{ VUE_APP_WSS_URL: "   " }]])(
    "returns an empty string when no URL is configured (%o)",
    (env) => {
      expect(getServerUrl(env)).toBe("");
    },
  );

  it("reads process.env by default", () => {
    vi.stubEnv("VUE_APP_WSS_URL", "ws://example.test");
    expect(getServerUrl()).toBe("ws://example.test/");
  });
});

describe("LiveSession", () => {
  let store;
  let session;

  beforeEach(() => {
    store = createFakeStore();
    // with no sessionId, the constructor does not open a socket
    session = new LiveSession(store);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe("as a player", () => {
    beforeEach(() => {
      session._isSpectator = true;
    });

    it.each([
      ["swap", [1, 2], "players/swap"],
      ["move", [1, 2], "players/move"],
      ["remove", 3, "players/remove"],
      ["marked", 4, "session/setMarkedPlayer"],
    ])("applies %s messages from the host", (command, params, mutation) => {
      session._handleMessage(message(command, params));
      expect(store.commit).toHaveBeenCalledWith(mutation, params);
    });

    it("ignores bye messages, which are only for the host", () => {
      session._players = { player2: Date.now() };
      session._handleBye("player2");
      expect(store.commit).not.toHaveBeenCalled();
    });
  });

  describe("as the host", () => {
    beforeEach(() => {
      session._isSpectator = false;
    });

    it.each([
      ["swap", [1, 2]],
      ["move", [1, 2]],
      ["remove", 3],
      ["marked", 4],
      ["isNight", true],
      ["nomination", [0, 1]],
    ])("does not accept %s messages from players", (command, params) => {
      session._handleMessage(message(command, params));
      expect(store.commit).not.toHaveBeenCalled();
    });

    it("removes a player who leaves and updates the player count", () => {
      session._players = { player2: Date.now(), player3: Date.now() };
      session._handleBye("player2");
      expect(session._players).not.toHaveProperty("player2");
      expect(store.commit).toHaveBeenCalledWith("session/setPlayerCount", 1);
    });
  });

  describe("connecting", () => {
    beforeEach(() => {
      openedUrls = [];
      vi.stubGlobal("WebSocket", FakeWebSocket);
    });

    afterEach(() => {
      vi.unstubAllGlobals();
      vi.unstubAllEnvs();
    });

    it("opens the host connection on the configured server", () => {
      vi.stubEnv("VUE_APP_WSS_URL", "ws://example.test/");
      session = new LiveSession(store);
      session.connect("abc");
      expect(openedUrls).toEqual(["ws://example.test/abc/host"]);
    });

    it("opens a player connection with the player's id", () => {
      vi.stubEnv("VUE_APP_WSS_URL", "ws://example.test/");
      store.state.session.isSpectator = true;
      session = new LiveSession(store);
      session.connect("abc");
      expect(openedUrls).toEqual(["ws://example.test/abc/player1"]);
    });

    it("does not connect when no server URL is configured", () => {
      vi.stubEnv("VUE_APP_WSS_URL", "");
      vi.spyOn(console, "error").mockImplementation(() => {});
      session = new LiveSession(store);
      session.connect("abc");
      expect(openedUrls).toHaveLength(0);
      expect(console.error).toHaveBeenCalled();
      expect(store.commit).toHaveBeenCalledWith("session/setSessionId", "");
    });
  });

  it("ignores messages that are not valid JSON", () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    expect(() => session._handleMessage({ data: "not json" })).not.toThrow();
    expect(store.commit).not.toHaveBeenCalled();
  });
});
