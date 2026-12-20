import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetStore } from "../helpers/mount";
import { getServerUrl, LiveSession } from "../../../src/store/socket";

// Stands in for the browser's WebSocket. Tests play the server's part: they open the connection, deliver
// messages and close it, and read what LiveSession sent.
let opened = [];

class FakeWebSocket {
  constructor(url) {
    this.url = url;
    this.readyState = 0;
    this.sent = [];
    this.listeners = [];
    opened.push(this);
  }

  addEventListener(type, listener) {
    if (type === "message") this.listeners.push(listener);
  }

  send(data) {
    this.sent.push(JSON.parse(data));
  }

  close(code) {
    this.closedWith = code;
  }

  open() {
    this.readyState = 1;
    this.onopen();
  }

  receive(command, params) {
    this.receiveRaw(JSON.stringify([command, params]));
  }

  receiveRaw(data) {
    this.listeners.forEach((listener) => listener({ data }));
  }

  serverClose(code, reason = "") {
    this.readyState = 3;
    this.onclose({ code, reason });
  }
}

const lastSocket = () => opened[opened.length - 1];

const commands = (socket) => socket.sent.map(([command]) => command);

const asPlayer = (store) => {
  store.commit("session/setSpectator", true);
  store.commit("session/setPlayerId", "player1");
};

const addPlayers = (store, count) => {
  for (let i = 0; i < count; i++) store.commit("players/add", `Player ${i}`);
};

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
  let mutations;

  const start = (setup = () => {}) => {
    ({ store, mutations } = resetStore(setup));
    const session = new LiveSession(store);
    return session;
  };

  const startConnected = (setup) => {
    const session = start(setup);
    session.connect("game");
    lastSocket().open();
    lastSocket().sent = [];
    mutations.length = 0;
    return { session, socket: lastSocket() };
  };

  const committed = (type) =>
    mutations.filter((mutation) => mutation.type === type);

  beforeEach(() => {
    opened = [];
    vi.stubGlobal("WebSocket", FakeWebSocket);
    vi.stubEnv("VUE_APP_WSS_URL", "ws://example.test/");
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  describe("starting", () => {
    it("doesn't connect without a session", () => {
      start();
      expect(opened).toEqual([]);
    });

    it("rejoins the session saved from the last visit", () => {
      start((store) => store.commit("session/setSessionId", "game"));
      expect(lastSocket().url).toBe("ws://example.test/game/host");
    });
  });

  describe("connecting", () => {
    it("opens the host connection on the configured server", () => {
      start().connect("abc");
      expect(opened.map(({ url }) => url)).toEqual([
        "ws://example.test/abc/host",
      ]);
    });

    it("opens a player connection with the player's id", () => {
      start(asPlayer).connect("abc");
      expect(lastSocket().url).toBe("ws://example.test/abc/player1");
    });

    it("gives the player an id when they have none", () => {
      start((store) => store.commit("session/setSpectator", true)).connect(
        "abc",
      );
      const { playerId } = store.state.session;
      expect(playerId).toMatch(/^[0-9a-z]+$/);
      expect(lastSocket().url).toBe(`ws://example.test/abc/${playerId}`);
    });

    it("resets the player count and ping", () => {
      start((store) => {
        store.commit("session/setPlayerCount", 4);
        store.commit("session/setPing", 120);
      }).connect("abc");
      expect(store.state.session.playerCount).toBe(0);
      expect(store.state.session.ping).toBe(0);
    });

    it("closes the previous connection first", () => {
      const session = start();
      session.connect("first");
      lastSocket().open();
      session.connect("second");
      expect(opened[0].closedWith).toBe(1000);
      expect(lastSocket().url).toBe("ws://example.test/second/host");
    });

    it("does not connect when no server URL is configured", () => {
      vi.stubEnv("VUE_APP_WSS_URL", "");
      vi.spyOn(console, "error").mockImplementation(() => {});
      start((store) => store.commit("session/setSessionId", "abc"));
      expect(opened).toEqual([]);
      expect(console.error).toHaveBeenCalled();
      expect(store.state.session.sessionId).toBe("");
    });

    it("sends nothing before the connection is open", () => {
      const session = start((store) => addPlayers(store, 2));
      session.connect("abc");
      session.sendGamestate();
      expect(lastSocket().sent).toEqual([]);
    });
  });

  describe("once open", () => {
    it("sends the host's game state to everyone, then pings with the player count", () => {
      start((store) => addPlayers(store, 1)).connect("abc");
      lastSocket().open();
      expect(commands(lastSocket())).toEqual(["edition", "gs", "ping"]);
      expect(lastSocket().sent[1][1].gamestate.map(({ name }) => name)).toEqual(
        ["Player 0"],
      );
      expect(lastSocket().sent[2]).toEqual(["ping", [0, "latency"]]);
    });

    it("asks the host for the game state as a player, then pings with the player's id", () => {
      start(asPlayer).connect("abc");
      lastSocket().open();
      expect(lastSocket().sent).toEqual([
        ["direct", { host: ["getGamestate", "player1"] }],
        ["ping", ["player1", "latency"]],
      ]);
    });

    it("pings every 30 seconds", () => {
      const { socket } = startConnected(asPlayer);
      vi.advanceTimersByTime(30 * 1000);
      expect(socket.sent).toEqual([["ping", ["player1", "latency"]]]);
      vi.advanceTimersByTime(30 * 1000);
      expect(commands(socket)).toEqual(["ping", "ping"]);
    });
  });

  describe("losing the connection", () => {
    it("reconnects to the same session after 3 seconds", () => {
      const { socket } = startConnected();
      socket.serverClose(1006);
      expect(store.state.session.isReconnecting).toBe(true);
      vi.advanceTimersByTime(2999);
      expect(opened).toHaveLength(1);
      vi.advanceTimersByTime(1);
      expect(opened).toHaveLength(2);
      expect(lastSocket().url).toBe("ws://example.test/game/host");
    });

    it("stops pinging while disconnected", () => {
      const { socket } = startConnected();
      socket.serverClose(1006);
      vi.advanceTimersByTime(60 * 1000);
      expect(socket.sent).toEqual([]);
    });

    it("ends the session when the server closes it normally, showing its reason", () => {
      const alert = vi.spyOn(window, "alert").mockImplementation(() => {});
      const { socket } = startConnected();
      store.commit("session/setSessionId", "game");
      socket.serverClose(1000, "The session is full");
      expect(store.state.session.sessionId).toBe("");
      expect(alert).toHaveBeenCalledWith("The session is full");
      vi.advanceTimersByTime(60 * 1000);
      expect(opened).toHaveLength(1);
    });

    it("ends the session quietly when the server gives no reason", () => {
      const alert = vi.spyOn(window, "alert").mockImplementation(() => {});
      const { socket } = startConnected();
      socket.serverClose(1000);
      expect(alert).not.toHaveBeenCalled();
    });
  });

  describe("disconnecting", () => {
    it("says goodbye to the host as a player, and closes", () => {
      const { session, socket } = startConnected(asPlayer);
      session.disconnect();
      expect(socket.sent).toEqual([["direct", { host: ["bye", "player1"] }]]);
      expect(socket.closedWith).toBe(1000);
    });

    it("closes without a goodbye as the host", () => {
      const { session, socket } = startConnected();
      session.disconnect();
      expect(socket.sent).toEqual([]);
      expect(socket.closedWith).toBe(1000);
    });

    it("cancels a pending reconnect", () => {
      const { session, socket } = startConnected();
      socket.serverClose(1006);
      session.disconnect();
      expect(store.state.session.isReconnecting).toBe(false);
      vi.advanceTimersByTime(60 * 1000);
      expect(opened).toHaveLength(1);
    });
  });

  describe("receiving messages", () => {
    it("ignores messages that are not valid JSON", () => {
      vi.spyOn(console, "log").mockImplementation(() => {});
      const { socket } = startConnected(asPlayer);
      expect(() => socket.receiveRaw("not json")).not.toThrow();
      expect(mutations).toEqual([]);
    });

    describe("as a player", () => {
      it.each([
        ["swap", [1, 2], "players/swap"],
        ["move", [1, 2], "players/move"],
        ["remove", 3, "players/remove"],
        ["marked", 4, "session/setMarkedPlayer"],
      ])("applies %s messages from the host", (command, params, mutation) => {
        const { socket } = startConnected((store) => {
          asPlayer(store);
          addPlayers(store, 5);
        });
        socket.receive(command, params);
        expect(committed(mutation)).toEqual([
          { type: mutation, payload: params },
        ]);
      });

      it("ignores bye messages, which are only for the host", () => {
        const { socket } = startConnected(asPlayer);
        socket.receive("bye", "player2");
        expect(mutations).toEqual([]);
      });
    });

    describe("as the host", () => {
      it.each([
        ["swap", [1, 2]],
        ["move", [1, 2]],
        ["remove", 3],
        ["marked", 4],
        ["isNight", true],
        ["nomination", [0, 1]],
      ])("does not accept %s messages from players", (command, params) => {
        const { socket } = startConnected((store) => addPlayers(store, 5));
        socket.receive(command, params);
        expect(mutations).toEqual([]);
      });

      it("removes a player who leaves and updates the player count", () => {
        const { socket } = startConnected();
        socket.receive("ping", ["player2", 50]);
        socket.receive("ping", ["player3", 50]);
        expect(store.state.session.playerCount).toBe(2);
        socket.receive("bye", "player2");
        expect(store.state.session.playerCount).toBe(1);
      });
    });
  });
});
