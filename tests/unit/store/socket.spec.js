import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LiveSession } from "../../../src/store/socket";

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

  it("ignores messages that are not valid JSON", () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    expect(() => session._handleMessage({ data: "not json" })).not.toThrow();
    expect(store.commit).not.toHaveBeenCalled();
  });
});
