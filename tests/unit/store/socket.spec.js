import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import {
  commands,
  lastSocket,
  opened,
  useFakeWebSocket,
} from "../helpers/fakeWebSocket";
import { resetStore } from "../helpers/mount";
import { getServerUrl, LiveSession } from "../../../src/store/socket";

// the player's private key, saved from an earlier visit, and the public id derived from it
const PLAYER_KEY = "0".repeat(64);
const PLAYER_ID = "60e05bd1b195af2f94112fa7197a5c88";

// a session's private host key and the session id derived from it
const HOST_KEY = "2".repeat(64);
const SESSION = "2c0980abfb3e1ca8a252";

const asPlayer = (store) => {
  localStorage.setItem("playerKey", PLAYER_KEY);
  store.commit("session/setSpectator", true);
  store.commit("session/setPlayerId", PLAYER_ID);
};

const addPlayers = (store, count) => {
  for (let i = 0; i < count; i++) store.commit("players/add", `Player ${i}`);
};

describe("getServerUrl", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("returns the configured URL", async () => {
    expect(getServerUrl({ VITE_WSS_URL: "wss://example.test/" })).toBe(
      "wss://example.test/",
    );
  });

  it("adds a missing trailing slash", async () => {
    expect(getServerUrl({ VITE_WSS_URL: "wss://example.test:8080" })).toBe(
      "wss://example.test:8080/",
    );
  });

  it("trims whitespace", async () => {
    expect(getServerUrl({ VITE_WSS_URL: "  ws://localhost:8081/ " })).toBe(
      "ws://localhost:8081/",
    );
  });

  it.each([[{}], [{ VITE_WSS_URL: "" }], [{ VITE_WSS_URL: "   " }]])(
    "returns an empty string when no URL is configured (%o)",
    async (env) => {
      expect(getServerUrl(env)).toBe("");
    },
  );

  it("reads import.meta.env by default", async () => {
    vi.stubEnv("VITE_WSS_URL", "ws://example.test");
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

  const startConnected = async (setup) => {
    const session = start(setup);
    await session.connect("game");
    lastSocket().open();
    lastSocket().sent = [];
    mutations.length = 0;
    return { session, socket: lastSocket() };
  };

  const committed = (type) =>
    mutations.filter((mutation) => mutation.type === type);

  beforeEach(() => {
    useFakeWebSocket();
    vi.stubEnv("VITE_WSS_URL", "ws://example.test/");
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  describe("starting", () => {
    it("doesn't connect without a session", async () => {
      start();
      expect(opened).toEqual([]);
    });

    it("rejoins the session saved from the last visit", async () => {
      start((store) => store.commit("session/setSessionId", "game"));
      expect(lastSocket().url).toBe("ws://example.test/game/host");
    });
  });

  describe("connecting", () => {
    it("opens the host connection on the configured server", async () => {
      start().connect("abc");
      expect(opened.map(({ url }) => url)).toEqual([
        "ws://example.test/abc/host",
      ]);
    });

    it("opens a player connection with the player's id, offering their private key", async () => {
      await start(asPlayer).connect("abc");
      expect(lastSocket().url).toBe(`ws://example.test/abc/${PLAYER_ID}`);
      expect(lastSocket().protocols).toEqual(["townsquare", PLAYER_KEY]);
    });

    it("opens the host connection without a key for a session started elsewhere", async () => {
      await start().connect("abc");
      expect(lastSocket().protocols).toEqual([]);
    });

    it("opens the host connection with the session's host key when this browser started it", async () => {
      await start(() =>
        localStorage.setItem(
          "hostSession",
          JSON.stringify({ id: SESSION, key: HOST_KEY }),
        ),
      ).connect(SESSION);
      expect(lastSocket().url).toBe(`ws://example.test/${SESSION}/host`);
      expect(lastSocket().protocols).toEqual(["townsquare", HOST_KEY]);
    });

    it("gives a new player a key, and the id derived from it", async () => {
      await start((store) =>
        store.commit("session/setSpectator", true),
      ).connect("abc");
      const { playerId } = store.state.session;
      expect(playerId).toMatch(/^[0-9a-f]{32}$/);
      expect(lastSocket().url).toBe(`ws://example.test/abc/${playerId}`);
      const [, key] = lastSocket().protocols;
      expect(localStorage.getItem("playerKey")).toBe(key);
    });

    it("replaces an id from an older version of the app with the one derived from the key", async () => {
      await start((store) => {
        localStorage.setItem("playerKey", PLAYER_KEY);
        store.commit("session/setSpectator", true);
        store.commit("session/setPlayerId", "oldid123");
      }).connect("abc");
      expect(store.state.session.playerId).toBe(PLAYER_ID);
      expect(lastSocket().url).toBe(`ws://example.test/abc/${PLAYER_ID}`);
    });

    it("keeps the same id across reconnects", async () => {
      const { socket } = await startConnected(asPlayer);
      socket.serverClose(1006);
      await vi.advanceTimersByTimeAsync(3000);
      await vi.waitFor(() => expect(opened).toHaveLength(2));
      expect(lastSocket().url).toBe(`ws://example.test/game/${PLAYER_ID}`);
      expect(lastSocket().protocols).toEqual(["townsquare", PLAYER_KEY]);
    });

    it("doesn't connect if the player leaves while their identity loads", async () => {
      const session = start(asPlayer);
      const connecting = session.connect("abc");
      session.disconnect();
      await connecting;
      expect(opened).toEqual([]);
    });

    it("only opens the latest of two quick connects", async () => {
      const session = start(asPlayer);
      const first = session.connect("first");
      const second = session.connect("second");
      await Promise.all([first, second]);
      expect(opened.map(({ url }) => url)).toEqual([
        `ws://example.test/second/${PLAYER_ID}`,
      ]);
    });

    it("resets the player count and ping", async () => {
      start((store) => {
        store.commit("session/setPlayerCount", 4);
        store.commit("session/setPing", 120);
      }).connect("abc");
      expect(store.state.session.playerCount).toBe(0);
      expect(store.state.session.ping).toBe(0);
    });

    it("closes the previous connection first", async () => {
      const session = start();
      session.connect("first");
      lastSocket().open();
      session.connect("second");
      expect(opened[0].closedWith).toBe(1000);
      expect(lastSocket().url).toBe("ws://example.test/second/host");
    });

    it("does not connect when no server URL is configured", async () => {
      vi.stubEnv("VITE_WSS_URL", "");
      vi.spyOn(console, "error").mockImplementation(() => {});
      start((store) => store.commit("session/setSessionId", "abc"));
      expect(opened).toEqual([]);
      expect(console.error).toHaveBeenCalled();
      expect(store.state.session.sessionId).toBe("");
    });

    it("sends nothing before the connection is open", async () => {
      const session = start((store) => addPlayers(store, 2));
      session.connect("abc");
      session.sendGamestate();
      expect(lastSocket().sent).toEqual([]);
    });
  });

  describe("once open", () => {
    it("sends the host's game state to everyone, then pings with the player count", async () => {
      start((store) => addPlayers(store, 1)).connect("abc");
      lastSocket().open();
      expect(commands(lastSocket())).toEqual(["edition", "gs", "ping"]);
      expect(lastSocket().sent[1][1].gamestate.map(({ name }) => name)).toEqual(
        ["Player 0"],
      );
      expect(lastSocket().sent[2]).toEqual(["ping", [0, "latency"]]);
    });

    it("asks the host for the game state as a player, then pings with the player's id", async () => {
      await start(asPlayer).connect("abc");
      lastSocket().open();
      expect(lastSocket().sent).toEqual([
        ["direct", { host: ["getGamestate", PLAYER_ID] }],
        ["ping", [PLAYER_ID, "latency"]],
      ]);
    });

    it("pings every 30 seconds", async () => {
      const { socket } = await startConnected(asPlayer);
      vi.advanceTimersByTime(30 * 1000);
      expect(socket.sent).toEqual([["ping", [PLAYER_ID, "latency"]]]);
      vi.advanceTimersByTime(30 * 1000);
      expect(commands(socket)).toEqual(["ping", "ping"]);
    });
  });

  describe("losing the connection", () => {
    it("reconnects to the same session after 3 seconds", async () => {
      const { socket } = await startConnected();
      socket.serverClose(1006);
      expect(store.state.session.isReconnecting).toBe(true);
      vi.advanceTimersByTime(2999);
      expect(opened).toHaveLength(1);
      vi.advanceTimersByTime(1);
      expect(opened).toHaveLength(2);
      expect(lastSocket().url).toBe("ws://example.test/game/host");
    });

    it("stops pinging while disconnected", async () => {
      const { socket } = await startConnected();
      socket.serverClose(1006);
      vi.advanceTimersByTime(60 * 1000);
      expect(socket.sent).toEqual([]);
    });

    it("ends the session when the server closes it normally, showing its reason", async () => {
      const alert = vi.spyOn(window, "alert").mockImplementation(() => {});
      const { socket } = await startConnected();
      store.commit("session/setSessionId", "game");
      socket.serverClose(1000, "The session is full");
      expect(store.state.session.sessionId).toBe("");
      expect(alert).toHaveBeenCalledWith("The session is full");
      vi.advanceTimersByTime(60 * 1000);
      expect(opened).toHaveLength(1);
    });

    it("ends the session quietly when the server gives no reason", async () => {
      const alert = vi.spyOn(window, "alert").mockImplementation(() => {});
      const { socket } = await startConnected();
      socket.serverClose(1000);
      expect(alert).not.toHaveBeenCalled();
    });
  });

  describe("disconnecting", () => {
    it("says goodbye to the host as a player, and closes", async () => {
      const { session, socket } = await startConnected(asPlayer);
      session.disconnect();
      expect(socket.sent).toEqual([["direct", { host: ["bye", PLAYER_ID] }]]);
      expect(socket.closedWith).toBe(1000);
    });

    it("closes without a goodbye as the host", async () => {
      const { session, socket } = await startConnected();
      session.disconnect();
      expect(socket.sent).toEqual([]);
      expect(socket.closedWith).toBe(1000);
    });

    it("cancels a pending reconnect", async () => {
      const { session, socket } = await startConnected();
      socket.serverClose(1006);
      session.disconnect();
      expect(store.state.session.isReconnecting).toBe(false);
      vi.advanceTimersByTime(60 * 1000);
      expect(opened).toHaveLength(1);
    });
  });

  describe("receiving messages", () => {
    it("ignores messages that are not valid JSON", async () => {
      vi.spyOn(console, "log").mockImplementation(() => {});
      const { socket } = await startConnected(asPlayer);
      expect(() => socket.receiveRaw("not json")).not.toThrow();
      expect(mutations).toEqual([]);
    });

    describe("as a player", () => {
      it.each([
        ["swap", [1, 2], "players/swap"],
        ["move", [1, 2], "players/move"],
        ["remove", 3, "players/remove"],
        ["marked", 4, "session/setMarkedPlayer"],
        ["isNight", true, "toggleNight"],
        ["votingSpeed", 2000, "session/setVotingSpeed"],
        ["isVoteInProgress", true, "session/setVoteInProgress"],
      ])(
        "applies %s messages from the host",
        async (command, params, mutation) => {
          const { socket } = await startConnected((store) => {
            asPlayer(store);
            addPlayers(store, 5);
          });
          socket.receive(command, params);
          expect(committed(mutation)).toEqual([
            { type: mutation, payload: params },
          ]);
        },
      );

      it.each([
        ["edition", { edition: { id: "bmr" } }],
        ["fabled", [{ id: "angel" }]],
        ["gs", { gamestate: [], isLightweight: true }],
        ["player", { index: 0, property: "isDead", value: true }],
        ["nomination", [0, 1]],
        ["swap", [1, 2]],
        ["move", [1, 2]],
        ["remove", 3],
        ["marked", 4],
        ["isNight", true],
        ["isVoteHistoryAllowed", false],
        ["votingSpeed", 2000],
        ["clearVoteHistory", undefined],
        ["isVoteInProgress", true],
        ["lock", [2, true]],
      ])(
        "ignores %s messages from anyone but the host",
        async (command, params) => {
          const { socket } = await startConnected((store) => {
            asPlayer(store);
            addPlayers(store, 5);
          });
          socket.receive(command, params, "player2");
          expect(mutations).toEqual([]);
        },
      );

      it("clears their vote history when the host changes who can see it", async () => {
        const { socket } = await startConnected((store) => {
          asPlayer(store);
          store.commit("session/setVoteHistoryAllowed", false);
        });
        socket.receive("isVoteHistoryAllowed", true);
        expect(mutations).toEqual([
          { type: "session/setVoteHistoryAllowed", payload: true },
          { type: "session/clearVoteHistory", payload: undefined },
        ]);
      });

      it("clears their vote history when the host clears it", async () => {
        const { socket } = await startConnected(asPlayer);
        socket.receive("clearVoteHistory");
        expect(mutations).toEqual([
          { type: "session/clearVoteHistory", payload: undefined },
        ]);
      });

      it("ignores bye messages, which are only for the host", async () => {
        const { socket } = await startConnected(asPlayer);
        socket.receive("bye", "player2", "player2");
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
        ["votingSpeed", 2000],
        ["isVoteInProgress", true],
        ["isVoteHistoryAllowed", false],
        ["clearVoteHistory", undefined],
        ["lock", [2, true]],
      ])(
        "does not accept %s messages from players",
        async (command, params) => {
          const { socket } = await startConnected((store) =>
            addPlayers(store, 5),
          );
          socket.receive(command, params);
          expect(mutations).toEqual([]);
        },
      );

      it("removes a player who leaves and updates the player count", async () => {
        const { socket } = await startConnected();
        socket.receive("ping", ["player2", 50], "player2");
        socket.receive("ping", ["player3", 50], "player3");
        expect(store.state.session.playerCount).toBe(2);
        socket.receive("bye", "player2", "player2");
        expect(store.state.session.playerCount).toBe(1);
      });

      it("only lets a player say goodbye for themselves", async () => {
        const { socket } = await startConnected((store) =>
          addPlayers(store, 1),
        );
        socket.receive("ping", ["player2", 50], "player2");
        socket.receive("claim", [0, "player2"], "player2");
        socket.receive("ping", ["player3", 50], "player3");
        socket.receive("bye", "player2", "player3");
        // the next ping frees the seats of players who have left
        socket.receive("ping", ["player4", 50], "player4");
        expect(store.state.players.players[0].id).toBe("player2");
      });
    });
  });

  describe("game state", () => {
    const setRole = (store, index, roleId) =>
      store.commit("players/update", {
        player: store.state.players.players[index],
        property: "role",
        value:
          store.state.roles.get(roleId) ||
          store.getters.rolesJSONbyId.get(roleId),
      });

    const updatePlayer = (store, index, property, value) =>
      store.commit("players/update", {
        player: store.state.players.players[index],
        property,
        value,
      });

    const customScript = (store) => {
      store.commit("setCustomRoles", [
        { id: "imp" },
        {
          id: "mycustom",
          name: "My Custom",
          ability: "Does things.",
          team: "townsfolk",
          reminders: ["Marked"],
        },
        {
          id: "myfabled",
          name: "My Fabled",
          ability: "Watches.",
          team: "fabled",
        },
      ]);
      store.commit("setEdition", { id: "custom", name: "Mine" });
    };

    const sentGamestate = (socket) =>
      socket.sent.find(([command]) => command === "gs")[1];

    const players = () =>
      store.state.players.players.map(
        ({ name, id, isDead, isVoteless, pronouns, role }) => ({
          name,
          id,
          isDead,
          isVoteless,
          pronouns,
          role: role.id,
        }),
      );

    const fullState = (changes) => ({
      gamestate: [],
      isNight: false,
      isVoteHistoryAllowed: true,
      nomination: false,
      votingSpeed: 3000,
      lockedVote: 0,
      isVoteInProgress: false,
      markedPlayer: -1,
      fabled: [],
      ...changes,
    });

    describe("sent by the host", () => {
      it("answers whoever asked for it, not the id written in the request", async () => {
        const { socket } = await startConnected((store) =>
          addPlayers(store, 1),
        );
        socket.receive("getGamestate", "player9", "player2");
        expect(socket.sent.map(([, params]) => Object.keys(params))).toEqual([
          ["player2"],
          ["player2"],
        ]);
      });

      it("answers a player who asks for it, directly", async () => {
        const { socket } = await startConnected((store) =>
          addPlayers(store, 1),
        );
        socket.receive("getGamestate", "player2", "player2");
        expect(
          socket.sent.map(([command, params]) => [
            command,
            Object.keys(params),
          ]),
        ).toEqual([
          ["direct", ["player2"]],
          ["direct", ["player2"]],
        ]);
        expect(socket.sent.map(([, params]) => params.player2[0])).toEqual([
          "edition",
          "gs",
        ]);
      });

      it("includes each player's public details, but only travelers' characters", async () => {
        const { session, socket } = await startConnected((store) => {
          addPlayers(store, 3);
          setRole(store, 0, "imp");
          setRole(store, 1, "thief");
          updatePlayer(store, 1, "isDead", true);
          updatePlayer(store, 2, "pronouns", "she/her");
          updatePlayer(store, 2, "reminders", [{ role: "imp", name: "Dead" }]);
        });
        socket.receive("ping", ["player3", 50], "player3");
        socket.receive("claim", [2, "player3"], "player3");
        session.sendGamestate();
        expect(sentGamestate(socket).gamestate).toEqual([
          {
            name: "Player 0",
            id: "",
            isDead: false,
            isVoteless: false,
            pronouns: "",
          },
          {
            name: "Player 1",
            id: "",
            isDead: true,
            isVoteless: false,
            pronouns: "",
            roleId: "thief",
          },
          {
            name: "Player 2",
            id: "player3",
            isDead: false,
            isVoteless: false,
            pronouns: "she/her",
          },
        ]);
      });

      it("includes the state of the day, nominations and fabled", async () => {
        const { session, socket } = await startConnected((store) => {
          addPlayers(store, 3);
          store.commit("toggleNight", true);
          store.commit("session/setVoteHistoryAllowed", false);
          store.commit("session/setMarkedPlayer", 2);
          store.commit("players/setFabled", {
            fabled: [store.state.fabled.get("angel")],
          });
        });
        session.sendGamestate();
        expect(sentGamestate(socket)).toEqual({
          gamestate: expect.any(Array),
          isNight: true,
          isVoteHistoryAllowed: false,
          nomination: false,
          votingSpeed: 3000,
          lockedVote: 0,
          isVoteInProgress: false,
          markedPlayer: 2,
          fabled: [{ id: "angel" }],
        });
      });

      it("includes the votes during a nomination", async () => {
        const { session, socket } = await startConnected((store) => {
          addPlayers(store, 3);
          store.commit("session/nomination", {
            nomination: [0, 1],
            votes: [true, false, true],
            lockedVote: 2,
            isVoteInProgress: true,
          });
        });
        session.sendGamestate();
        expect(sentGamestate(socket)).toMatchObject({
          nomination: [0, 1],
          votes: [true, false, true],
          lockedVote: 2,
          isVoteInProgress: true,
        });
      });

      it("can send only the players", async () => {
        const { session, socket } = await startConnected((store) =>
          addPlayers(store, 1),
        );
        session.sendGamestate("", true);
        expect(socket.sent).toEqual([
          [
            "gs",
            {
              gamestate: [expect.objectContaining({ name: "Player 0" })],
              isLightweight: true,
            },
          ],
        ]);
      });

      it("sends an official edition by its id", async () => {
        const { session, socket } = await startConnected((store) =>
          store.commit("setEdition", { id: "bmr" }),
        );
        session.sendEdition();
        expect(socket.sent).toEqual([["edition", { edition: { id: "bmr" } }]]);
      });

      it("sends a custom script with its characters, which players can load", async () => {
        const { session, socket } = await startConnected(customScript);
        session.sendEdition();
        const [[command, { edition, roles }]] = socket.sent;
        expect(command).toBe("edition");
        expect(edition).toMatchObject({ id: "custom", name: "Mine" });
        expect(roles).toContainEqual({ id: "imp" });

        const player = await startConnected(asPlayer);
        player.socket.receive("edition", { edition, roles });
        expect(store.state.roles.get("mycustom")).toMatchObject({
          name: "My Custom",
          ability: "Does things.",
          reminders: ["Marked"],
        });
        expect(store.state.roles.get("imp").name).toBe("Imp");
      });

      it("sends official fabled by id and custom fabled in full", async () => {
        const { session, socket } = await startConnected((store) => {
          customScript(store);
          store.commit("players/setFabled", {
            fabled: [
              store.state.fabled.get("angel"),
              store.state.fabled.get("myfabled"),
            ],
          });
        });
        session.sendFabled();
        expect(socket.sent).toEqual([
          [
            "fabled",
            [
              { id: "angel" },
              expect.objectContaining({ id: "myfabled", name: "My Fabled" }),
            ],
          ],
        ]);
      });

      it("sends player changes by seat, but never reminders", async () => {
        const { session, socket } = await startConnected((store) =>
          addPlayers(store, 2),
        );
        const player = store.state.players.players[1];
        session.sendPlayer({ player, property: "isDead", value: true });
        session.sendPlayer({ player, property: "reminders", value: [] });
        expect(socket.sent).toEqual([
          ["player", { index: 1, property: "isDead", value: true }],
        ]);
      });

      it("sends only travelers' characters, and when someone stops being one", async () => {
        const { session, socket } = await startConnected((store) =>
          addPlayers(store, 1),
        );
        const player = store.state.players.players[0];
        const role = (id) =>
          store.state.roles.get(id) || store.getters.rolesJSONbyId.get(id);
        session.sendPlayer({ player, property: "role", value: role("imp") });
        session.sendPlayer({ player, property: "role", value: role("thief") });
        session.sendPlayer({ player, property: "role", value: role("imp") });
        session.sendPlayer({ player, property: "role", value: role("imp") });
        expect(socket.sent).toEqual([
          ["player", { index: 0, property: "role", value: "thief" }],
          ["player", { index: 0, property: "role", value: "" }],
        ]);
      });

      it("is never sent by players", async () => {
        const { session, socket } = await startConnected((store) => {
          asPlayer(store);
          addPlayers(store, 1);
          customScript(store);
        });
        socket.receive("getGamestate", "player2", "player2");
        session.sendGamestate();
        session.sendEdition();
        session.sendFabled();
        session.sendPlayer({
          player: store.state.players.players[0],
          property: "isDead",
          value: true,
        });
        expect(socket.sent).toEqual([]);
      });
    });

    describe("received by a player", () => {
      const startPlayer = async (setup = () => {}) =>
        (
          await startConnected((store) => {
            asPlayer(store);
            setup(store);
          })
        ).socket;

      const player = (name, changes = {}) => ({
        name,
        id: "",
        isDead: false,
        isVoteless: false,
        pronouns: "",
        ...changes,
      });

      it("adds the host's players and their details", async () => {
        (await startPlayer()).receive(
          "gs",
          fullState({
            gamestate: [
              player("Alice", { id: "player1", pronouns: "she/her" }),
              player("Bob", { isDead: true, isVoteless: true }),
            ],
          }),
        );
        expect(players()).toEqual([
          {
            name: "Alice",
            id: "player1",
            isDead: false,
            isVoteless: false,
            pronouns: "she/her",
            role: undefined,
          },
          {
            name: "Bob",
            id: "",
            isDead: true,
            isVoteless: true,
            pronouns: "",
            role: undefined,
          },
        ]);
      });

      it("removes players the host no longer has", async () => {
        (await startPlayer((store) => addPlayers(store, 3))).receive(
          "gs",
          fullState({ gamestate: [player("Alice")] }),
        );
        expect(players().map(({ name }) => name)).toEqual(["Alice"]);
      });

      it("keeps the characters a player noted for others", async () => {
        (
          await startPlayer((store) => {
            addPlayers(store, 1);
            setRole(store, 0, "empath");
          })
        ).receive("gs", fullState({ gamestate: [player("Player 0")] }));
        expect(players()[0].role).toBe("empath");
      });

      it("shows travelers, including ones from other editions", async () => {
        (await startPlayer()).receive(
          "gs",
          fullState({
            gamestate: [
              player("Alice", { roleId: "thief" }),
              player("Bob", { roleId: "bishop" }),
              player("Carol", { roleId: "nonsense" }),
            ],
          }),
        );
        expect(players().map(({ role }) => role)).toEqual([
          "thief",
          "bishop",
          undefined,
        ]);
      });

      it("removes the character of someone who is no longer a traveler", async () => {
        (
          await startPlayer((store) => {
            addPlayers(store, 1);
            setRole(store, 0, "thief");
          })
        ).receive("gs", fullState({ gamestate: [player("Player 0")] }));
        expect(store.state.players.players[0].role).toEqual({});
      });

      it("takes on the state of the day, nominations and fabled", async () => {
        (await startPlayer()).receive(
          "gs",
          fullState({
            gamestate: [player("Alice"), player("Bob"), player("Carol")],
            isNight: true,
            isVoteHistoryAllowed: false,
            nomination: [0, 1],
            votes: [true, false, true],
            votingSpeed: 2000,
            lockedVote: 2,
            isVoteInProgress: true,
            markedPlayer: 1,
            fabled: [
              { id: "angel" },
              { id: "myfabled", name: "My Fabled", isCustom: true },
            ],
          }),
        );
        const { session, grimoire } = store.state;
        expect(grimoire.isNight).toBe(true);
        expect(session).toMatchObject({
          isVoteHistoryAllowed: false,
          nomination: [0, 1],
          votes: [true, false, true],
          votingSpeed: 2000,
          lockedVote: 2,
          isVoteInProgress: true,
          markedPlayer: 1,
        });
        expect(store.state.players.fabled).toEqual([
          store.state.fabled.get("angel"),
          { id: "myfabled", name: "My Fabled", isCustom: true },
        ]);
      });

      it("leaves everything but the players alone for a players-only update", async () => {
        (
          await startPlayer((store) => store.commit("toggleNight", true))
        ).receive("gs", { gamestate: [player("Alice")], isLightweight: true });
        expect(players().map(({ name }) => name)).toEqual(["Alice"]);
        expect(store.state.grimoire.isNight).toBe(true);
      });

      it("switches to an official edition", async () => {
        (await startPlayer()).receive("edition", { edition: { id: "snv" } });
        expect(store.state.edition.id).toBe("snv");
        expect(store.state.roles.has("vortox")).toBe(true);
      });

      it("leaves a session whose custom characters it can't find, and asks for the script", async () => {
        const alert = vi.spyOn(window, "alert").mockImplementation(() => {});
        const socket = await startPlayer();
        socket.receive("edition", {
          edition: { id: "custom", name: "Mine" },
          roles: [{ id: "imp" }, { id: "unknownthing" }],
        });
        expect(alert).toHaveBeenCalledWith(
          expect.stringContaining("Missing roles: unknownthing"),
        );
        expect(socket.closedWith).toBe(1000);
        expect(store.state.modals.edition).toBe(true);
      });

      it("takes on the fabled in play", async () => {
        (await startPlayer()).receive("fabled", [
          { id: "angel" },
          { id: "myfabled", name: "My Fabled", isCustom: true },
        ]);
        expect(store.state.players.fabled.map(({ id }) => id)).toEqual([
          "angel",
          "myfabled",
        ]);
        expect(store.state.players.fabled[0].name).toBe("Angel");
      });

      it("applies player changes by seat", async () => {
        (await startPlayer((store) => addPlayers(store, 2))).receive("player", {
          index: 1,
          property: "isDead",
          value: true,
        });
        expect(players().map(({ isDead }) => isDead)).toEqual([false, true]);
      });

      it("ignores changes to seats that don't exist", async () => {
        (await startPlayer((store) => addPlayers(store, 1))).receive("player", {
          index: 4,
          property: "isDead",
          value: true,
        });
        expect(mutations).toEqual([]);
      });

      it("shows a character the host sends, from any edition", async () => {
        const socket = await startPlayer((store) => addPlayers(store, 3));
        socket.receive("player", { index: 0, property: "role", value: "imp" });
        socket.receive("player", {
          index: 1,
          property: "role",
          value: "bishop",
        });
        socket.receive("player", {
          index: 2,
          property: "role",
          value: "nonsense",
        });
        expect(players().map(({ role }) => role)).toEqual([
          "imp",
          "bishop",
          undefined,
        ]);
      });

      it("clears the character of someone who stops being a traveler", async () => {
        (
          await startPlayer((store) => {
            addPlayers(store, 1);
            setRole(store, 0, "thief");
          })
        ).receive("player", { index: 0, property: "role", value: "" });
        expect(store.state.players.players[0].role).toEqual({});
      });
    });

    describe("received by the host", () => {
      it.each([
        ["gs", fullState({ gamestate: [] })],
        ["edition", { edition: { id: "bmr" } }],
        ["fabled", [{ id: "angel" }]],
        ["player", { index: 0, property: "isDead", value: true }],
      ])("ignores %s messages from players", async (command, params) => {
        const { socket } = await startConnected((store) =>
          addPlayers(store, 1),
        );
        socket.receive(command, params);
        expect(mutations).toEqual([]);
      });
    });
  });

  describe("seats", () => {
    const seatIds = () => store.state.players.players.map(({ id }) => id);

    const claimSeat = (store, index, playerId) =>
      store.commit("players/update", {
        player: store.state.players.players[index],
        property: "id",
        value: playerId,
      });

    describe("claimed by a player", () => {
      it.each([
        ["an empty seat", 1, [1, PLAYER_ID]],
        ["no seat, to leave theirs", -1, [-1, PLAYER_ID]],
      ])("asks the host for %s", async (_, seat, params) => {
        const { session, socket } = await startConnected((store) => {
          asPlayer(store);
          addPlayers(store, 3);
        });
        session.claimSeat(seat);
        expect(socket.sent).toEqual([["claim", params]]);
      });

      it("doesn't ask for a taken seat or one that doesn't exist", async () => {
        const { session, socket } = await startConnected((store) => {
          asPlayer(store);
          addPlayers(store, 2);
          claimSeat(store, 0, "player2");
        });
        session.claimSeat(0);
        session.claimSeat(2);
        expect(socket.sent).toEqual([]);
      });

      it("isn't something the host does", async () => {
        const { session, socket } = await startConnected((store) =>
          addPlayers(store, 2),
        );
        session.claimSeat(1);
        expect(socket.sent).toEqual([]);
      });
    });

    describe("claims received by the host", () => {
      it("seat the player", async () => {
        const { socket } = await startConnected((store) =>
          addPlayers(store, 3),
        );
        socket.receive("ping", ["player2", 50], "player2");
        socket.receive("claim", [1, "player2"], "player2");
        expect(seatIds()).toEqual(["", "player2", ""]);
      });

      it("seat the player who sent the claim, not the id written in it", async () => {
        const { socket } = await startConnected((store) =>
          addPlayers(store, 3),
        );
        socket.receive("ping", ["player2", 50], "player2");
        socket.receive("claim", [1, "player3"], "player2");
        expect(seatIds()).toEqual(["", "player2", ""]);
      });

      it("move a player from their old seat", async () => {
        const { socket } = await startConnected((store) =>
          addPlayers(store, 3),
        );
        socket.receive("ping", ["player2", 50], "player2");
        socket.receive("claim", [1, "player2"], "player2");
        socket.receive("claim", [2, "player2"], "player2");
        expect(seatIds()).toEqual(["", "", "player2"]);
      });

      it("free the seat of a player who leaves it", async () => {
        const { socket } = await startConnected((store) =>
          addPlayers(store, 3),
        );
        socket.receive("ping", ["player2", 50], "player2");
        socket.receive("claim", [1, "player2"], "player2");
        socket.receive("claim", [-1, "player2"], "player2");
        expect(seatIds()).toEqual(["", "", ""]);
      });

      it("ignore seats that don't exist", async () => {
        const { socket } = await startConnected((store) =>
          addPlayers(store, 2),
        );
        socket.receive("claim", [5, "player2"], "player2");
        expect(seatIds()).toEqual(["", ""]);
      });

      it("count the player as connected, once", async () => {
        const { socket } = await startConnected((store) =>
          addPlayers(store, 3),
        );
        socket.receive("ping", ["player2", 50], "player2");
        socket.receive("claim", [1, "player2"], "player2");
        expect(store.state.session.playerCount).toBe(1);
      });

      it("are kept when they arrive before the player's first ping", async () => {
        const { socket } = await startConnected((store) =>
          addPlayers(store, 3),
        );
        socket.receive("claim", [1, "player2"], "player2");
        expect(seatIds()).toEqual(["", "player2", ""]);
        expect(store.state.session.playerCount).toBe(1);
      });
    });

    it("claims aren't accepted by players", async () => {
      const { socket } = await startConnected((store) => {
        asPlayer(store);
        addPlayers(store, 2);
      });
      socket.receive("claim", [1, "player2"], "player2");
      expect(mutations).toEqual([]);
    });

    describe("handing out characters", () => {
      it("sends each seated player only their own character", async () => {
        const { session, socket } = await startConnected((store) => {
          addPlayers(store, 3);
          store.commit("players/update", {
            player: store.state.players.players[0],
            property: "role",
            value: store.state.roles.get("imp"),
          });
          store.commit("players/update", {
            player: store.state.players.players[2],
            property: "role",
            value: store.state.roles.get("empath"),
          });
        });
        socket.receive("ping", ["player2", 50], "player2");
        socket.receive("ping", ["player4", 50], "player4");
        socket.receive("claim", [0, "player2"], "player2");
        socket.receive("claim", [2, "player4"], "player4");
        socket.sent = [];
        session.distributeRoles();
        expect(socket.sent).toEqual([
          [
            "direct",
            {
              player2: ["player", { index: 0, property: "role", value: "imp" }],
              player4: [
                "player",
                { index: 2, property: "role", value: "empath" },
              ],
            },
          ],
        ]);
      });

      it("sends nothing when nobody is seated", async () => {
        const { session, socket } = await startConnected((store) =>
          addPlayers(store, 2),
        );
        session.distributeRoles();
        expect(socket.sent).toEqual([]);
      });

      it("isn't something players can do", async () => {
        const { session, socket } = await startConnected((store) => {
          asPlayer(store);
          addPlayers(store, 2);
          claimSeat(store, 0, "player1");
        });
        session.distributeRoles();
        expect(socket.sent).toEqual([]);
      });
    });
  });

  describe("pings", () => {
    describe("received by the host", () => {
      it("count the connected players", async () => {
        const { socket } = await startConnected();
        socket.receive("ping", ["player2", 50], "player2");
        socket.receive("ping", ["player3", 50], "player3");
        socket.receive("ping", ["player2", 50], "player2");
        expect(store.state.session.playerCount).toBe(2);
      });

      it("count each player by who sent the ping, not the id written in it", async () => {
        const { socket } = await startConnected();
        socket.receive("ping", ["player9", 50], "player2");
        socket.receive("ping", ["player9", 50], "player3");
        expect(store.state.session.playerCount).toBe(2);
      });

      it("include the player count in the host's own pings", async () => {
        const { socket } = await startConnected();
        socket.receive("ping", ["player2", 50], "player2");
        socket.sent = [];
        vi.advanceTimersByTime(30 * 1000);
        expect(socket.sent).toEqual([["ping", [1, "latency"]]]);
      });

      it("show the average latency of the players", async () => {
        const { socket } = await startConnected();
        socket.receive("ping", ["player2", 40], "player2");
        socket.receive("ping", ["player3", 81], "player3");
        expect(store.state.session.ping).toBe(61);
      });

      it.each([0, -5, 30 * 1000, "latency"])(
        "ignore a latency of %s",
        async (latency) => {
          const { socket } = await startConnected();
          socket.receive("ping", ["player2", 40], "player2");
          socket.receive("ping", ["player3", latency], "player3");
          expect(store.state.session.ping).toBe(40);
          expect(store.state.session.playerCount).toBe(2);
        },
      );

      it("drop players who stop pinging, and free their seats", async () => {
        const { socket } = await startConnected((store) =>
          addPlayers(store, 2),
        );
        socket.receive("ping", ["player2", 50], "player2");
        socket.receive("claim", [0, "player2"], "player2");
        vi.advanceTimersByTime(30 * 1000);
        socket.receive("ping", ["player3", 50], "player3");
        vi.advanceTimersByTime(30 * 1000 + 1);
        socket.receive("ping", ["player3", 50], "player3");
        expect(store.state.session.playerCount).toBe(1);
        expect(store.state.players.players[0].id).toBe("");
      });

      describe("after the host reloads or reconnects", () => {
        // seats claimed before the reload, as the host's saved players have them
        const startWithSeats = () =>
          startConnected((store) => {
            addPlayers(store, 3);
            ["player2", "", "player3"].forEach((id, index) =>
              store.commit("players/update", {
                player: store.state.players.players[index],
                property: "id",
                value: id,
              }),
            );
          });

        const seatIds = () => store.state.players.players.map(({ id }) => id);

        it("keep players in their seats, and tell everyone", async () => {
          const { socket } = await startWithSeats();
          expect(seatIds()).toEqual(["player2", "", "player3"]);
          expect(store.state.session.playerCount).toBe(2);
          socket.serverClose(1006);
          await vi.advanceTimersByTimeAsync(3000);
          lastSocket().open();
          const gamestate = lastSocket().sent.find(
            ([command]) => command === "gs",
          );
          expect(gamestate[1].gamestate.map(({ id }) => id)).toEqual([
            "player2",
            "",
            "player3",
          ]);
          expect(seatIds()).toEqual(["player2", "", "player3"]);
        });

        it("keep the seat of a player who pings in time", async () => {
          const { socket } = await startWithSeats();
          vi.advanceTimersByTime(30 * 1000);
          socket.receive("ping", ["player2", 50], "player2");
          vi.advanceTimersByTime(30 * 1000 + 1);
          socket.receive("ping", ["player2", 50], "player2");
          expect(seatIds()).toEqual(["player2", "", ""]);
        });

        it("free the seat of a player who doesn't ping in time", async () => {
          const { socket } = await startWithSeats();
          vi.advanceTimersByTime(60 * 1000 + 1);
          socket.receive("ping", ["player3", 50], "player3");
          expect(seatIds()).toEqual(["", "", "player3"]);
        });
      });
    });

    describe("received by a player", () => {
      it("show the latency to the host and the player count", async () => {
        const { socket } = await startConnected(asPlayer);
        socket.receive("ping", [4, 120]);
        expect(store.state.session.ping).toBe(120);
        expect(store.state.session.playerCount).toBe(4);
      });

      it("leave the latency alone when there is none", async () => {
        const { socket } = await startConnected(asPlayer);
        socket.receive("ping", [4, 120]);
        socket.receive("ping", [4]);
        expect(store.state.session.ping).toBe(120);
      });
    });
  });

  describe("pronouns", () => {
    const pronouns = () =>
      store.state.players.players.map(({ pronouns }) => pronouns);

    it("can be sent for any seat by the host", async () => {
      const { session, socket } = await startConnected((store) =>
        addPlayers(store, 2),
      );
      session.sendPlayerPronouns({
        player: store.state.players.players[1],
        value: "they/them",
      });
      expect(socket.sent).toEqual([["pronouns", [1, "they/them"]]]);
    });

    it("can be sent by a player only for their own seat", async () => {
      const { session, socket } = await startConnected((store) => {
        asPlayer(store);
        addPlayers(store, 2);
        store.commit("players/update", {
          player: store.state.players.players[0],
          property: "id",
          value: PLAYER_ID,
        });
      });
      const [own, other] = store.state.players.players;
      session.sendPlayerPronouns({ player: other, value: "he/him" });
      session.sendPlayerPronouns({ player: own, value: "she/her" });
      expect(socket.sent).toEqual([["pronouns", [0, "she/her"]]]);
    });

    it("aren't sent back out when they came from the session", async () => {
      const { session, socket } = await startConnected((store) =>
        addPlayers(store, 1),
      );
      session.sendPlayerPronouns({
        player: store.state.players.players[0],
        value: "they/them",
        isFromSockets: true,
      });
      expect(socket.sent).toEqual([]);
    });

    const seat = (store, index, playerId) =>
      store.commit("players/update", {
        player: store.state.players.players[index],
        property: "id",
        value: playerId,
      });

    it.each([
      ["by the host from the player in that seat", () => {}, "player2"],
      ["by a player from the host", asPlayer, "host"],
      ["by a player from the player in that seat", asPlayer, "player2"],
    ])(
      "received %s are applied, marked as from the session",
      async (_, role, from) => {
        const { socket } = await startConnected((store) => {
          role(store);
          addPlayers(store, 2);
        });
        seat(store, 1, "player2");
        mutations.length = 0;
        socket.receive("pronouns", [1, "they/them"], from);
        expect(pronouns()).toEqual(["", "they/them"]);
        expect(committed("players/update")[0].payload).toMatchObject({
          property: "pronouns",
          value: "they/them",
          isFromSockets: true,
        });
      },
    );

    it.each([
      ["the host", () => {}],
      ["a player", asPlayer],
    ])(
      "received by %s from anyone but the host or the seat's player are ignored",
      async (_, role) => {
        const { socket } = await startConnected((store) => {
          role(store);
          addPlayers(store, 2);
        });
        seat(store, 1, "player2");
        socket.receive("pronouns", [1, "they/them"], "player3");
        socket.receive("pronouns", [0, "he/him"], "player3");
        expect(pronouns()).toEqual(["", ""]);
      },
    );

    it("for seats that don't exist are ignored", async () => {
      const { socket } = await startConnected((store) => addPlayers(store, 1));
      socket.receive("pronouns", [3, "they/them"]);
      expect(pronouns()).toEqual([""]);
    });
  });

  describe("storyteller controls", () => {
    it.each([
      [
        "setIsNight",
        [],
        ["isNight", true],
        (store) => store.commit("toggleNight", true),
      ],
      [
        "setVoteHistoryAllowed",
        [],
        ["isVoteHistoryAllowed", false],
        (store) => store.commit("session/setVoteHistoryAllowed", false),
      ],
      [
        "setVoteInProgress",
        [],
        ["isVoteInProgress", true],
        (store) => store.commit("session/setVoteInProgress", true),
      ],
      ["setVotingSpeed", [2000], ["votingSpeed", 2000], () => {}],
      ["setMarked", [2], ["marked", 2], () => {}],
      ["clearVoteHistory", [], ["clearVoteHistory", null], () => {}],
      ["swapPlayer", [[0, 1]], ["swap", [0, 1]], () => {}],
      ["movePlayer", [[0, 1]], ["move", [0, 1]], () => {}],
      ["removePlayer", [1], ["remove", 1], () => {}],
    ])("%s is sent by the host", async (method, args, sent, setup) => {
      const { session, socket } = await startConnected((store) => {
        addPlayers(store, 3);
        setup(store);
      });
      session[method](...args);
      expect(socket.sent).toEqual([sent]);
    });

    it.each([
      ["setIsNight", []],
      ["setVoteHistoryAllowed", []],
      ["setVoteInProgress", []],
      ["setVotingSpeed", [2000]],
      ["setMarked", [2]],
      ["clearVoteHistory", []],
      ["swapPlayer", [[0, 1]]],
      ["movePlayer", [[0, 1]]],
      ["removePlayer", [1]],
      ["lockVote", []],
      ["nomination", [[0, 1]]],
    ])("%s isn't sent by players", async (method, args) => {
      const { session, socket } = await startConnected((store) => {
        asPlayer(store);
        addPlayers(store, 3);
        store.commit("session/nomination", {
          nomination: [0, 1],
          lockedVote: 1,
        });
      });
      session[method](...args);
      expect(socket.sent).toEqual([]);
    });

    it("doesn't send an empty voting speed", async () => {
      const { session, socket } = await startConnected();
      session.setVotingSpeed(0);
      expect(socket.sent).toEqual([]);
    });
  });

  describe("voting", () => {
    const nominate = (store, changes = {}) =>
      store.commit("session/nomination", { nomination: [0, 1], ...changes });

    describe("nominations sent by the host", () => {
      it.each([
        ["a nomination", [0, 1]],
        ["a nomination wrapped in an object", { nomination: [0, 1] }],
      ])("include the voting speed with %s", async (_, payload) => {
        const { session, socket } = await startConnected((store) =>
          addPlayers(store, 3),
        );
        session.nomination(payload);
        expect(socket.sent).toEqual([
          ["votingSpeed", 3000],
          ["nomination", [0, 1]],
        ]);
      });

      it("announce the end of a nomination", async () => {
        const { session, socket } = await startConnected((store) =>
          addPlayers(store, 3),
        );
        session.nomination();
        expect(socket.sent).toEqual([
          ["votingSpeed", 3000],
          ["nomination", null],
        ]);
      });

      it("aren't sent for seats that don't exist", async () => {
        const { session, socket } = await startConnected((store) =>
          addPlayers(store, 3),
        );
        session.nomination([0, 3]);
        session.nomination([3, 0]);
        expect(socket.sent).toEqual([]);
      });
    });

    describe("nominations received by a player", () => {
      it("show the nomination", async () => {
        const { socket } = await startConnected((store) => {
          asPlayer(store);
          addPlayers(store, 3);
        });
        socket.receive("nomination", [0, 1]);
        expect(store.state.session.nomination).toEqual([0, 1]);
      });

      it("record a finished vote in the history when it ends", async () => {
        const { socket } = await startConnected((store) => {
          asPlayer(store);
          addPlayers(store, 3);
          nominate(store, { votes: [true, false, true], lockedVote: 4 });
        });
        socket.receive("nomination", null);
        expect(store.state.session.nomination).toBe(false);
        expect(store.state.session.voteHistory).toEqual([
          expect.objectContaining({
            nominator: "Player 0",
            nominee: "Player 1",
            votes: ["Player 0", "Player 2"],
          }),
        ]);
      });

      it("don't record a vote that didn't finish", async () => {
        const { socket } = await startConnected((store) => {
          asPlayer(store);
          addPlayers(store, 3);
          nominate(store, { votes: [true], lockedVote: 2 });
        });
        socket.receive("nomination", null);
        expect(store.state.session.nomination).toBe(false);
        expect(store.state.session.voteHistory).toEqual([]);
      });
    });

    describe("votes sent", () => {
      it("by a player, only for their own seat", async () => {
        const { session, socket } = await startConnected((store) => {
          asPlayer(store);
          addPlayers(store, 3);
          store.commit("players/update", {
            player: store.state.players.players[2],
            property: "id",
            value: PLAYER_ID,
          });
          nominate(store, { votes: [true, false, true] });
        });
        session.vote([0]);
        session.vote([2]);
        expect(socket.sent).toEqual([["vote", [2, true]]]);
      });

      it("by the host, for any seat", async () => {
        const { session, socket } = await startConnected((store) => {
          addPlayers(store, 3);
          nominate(store, { votes: [true, false, true] });
        });
        session.vote([1]);
        expect(socket.sent).toEqual([["vote", [1, false]]]);
      });
    });

    describe("votes received", () => {
      // with 4 players and Player 1 nominated, hands are counted from Player 2: seats 2, 3, 0, then 1.
      // Each seat i is claimed by "player<i>", after connecting, as the host frees seats nobody has pinged from.
      const startVote = async (lockedVote, setup = () => {}) => {
        const { socket } = await startConnected((store) => {
          setup(store);
          addPlayers(store, 4);
          nominate(store, { votes: [], lockedVote });
        });
        store.state.players.players.forEach((player, index) =>
          store.commit("players/update", {
            player,
            property: "id",
            value: `player${index}`,
          }),
        );
        return socket;
      };

      const votes = () => store.state.session.votes;

      it("count before the clock starts", async () => {
        (await startVote(0)).receive("vote", [2, true], "player2");
        expect(votes()[2]).toBe(true);
      });

      it("count from players whose hand the clock hasn't passed", async () => {
        const socket = await startVote(2);
        socket.receive("vote", [3, true], "player3");
        socket.receive("vote", [1, true], "player1");
        expect(votes()[3]).toBe(true);
        expect(votes()[1]).toBe(true);
      });

      it("don't count from players whose hand the clock has passed", async () => {
        const socket = await startVote(3);
        socket.receive("vote", [2, true], "player2");
        socket.receive("vote", [3, true], "player3");
        expect(votes()[2]).toBeUndefined();
        expect(votes()[3]).toBeUndefined();
      });

      it("don't count from a player who claims in the message to be the host", async () => {
        const socket = await startVote(3);
        socket.receive("vote", [2, true, true], "player2");
        expect(votes()[2]).toBeUndefined();
      });

      it("from the host always count", async () => {
        (await startVote(3, asPlayer)).receive("vote", [2, true], "host");
        expect(votes()[2]).toBe(true);
      });

      it.each([
        ["the host", () => {}],
        ["a player", asPlayer],
      ])("for another player's seat are ignored by %s", async (_, role) => {
        const socket = await startVote(0, role);
        socket.receive("vote", [3, true], "player2");
        socket.receive("vote", [4, true], "player2");
        expect(votes()).toEqual([]);
      });

      it("are ignored without a nomination", async () => {
        const { socket } = await startConnected((store) =>
          addPlayers(store, 3),
        );
        socket.receive("vote", [1, true], "player1");
        expect(store.state.session.votes).toEqual([]);
      });
    });

    describe("locking votes", () => {
      it("sends the host's count and the vote of the hand just locked", async () => {
        const { session, socket } = await startConnected((store) => {
          addPlayers(store, 4);
          nominate(store, {
            votes: [false, false, false, true],
            lockedVote: 3,
          });
        });
        session.lockVote();
        expect(socket.sent).toEqual([["lock", [3, true]]]);
      });

      it("moves a player's clock along", async () => {
        const { socket } = await startConnected((store) => {
          asPlayer(store);
          addPlayers(store, 4);
          nominate(store, { votes: [], lockedVote: 1 });
        });
        socket.receive("lock", [1]);
        expect(store.state.session.lockedVote).toBe(1);
        socket.receive("lock", [2, false]);
        expect(store.state.session.lockedVote).toBe(2);
      });

      it("corrects a player's copy of the locked vote to the host's", async () => {
        const { socket } = await startConnected((store) => {
          asPlayer(store);
          addPlayers(store, 4);
          nominate(store, {
            votes: [false, false, false, false],
            lockedVote: 2,
          });
        });
        socket.receive("lock", [3, true]);
        expect(store.state.session.votes).toEqual([false, false, false, true]);
      });

      it("leaves a matching locked vote alone", async () => {
        const { socket } = await startConnected((store) => {
          asPlayer(store);
          addPlayers(store, 4);
          nominate(store, {
            votes: [false, false, false, true],
            lockedVote: 2,
          });
        });
        socket.receive("lock", [3, true]);
        expect(committed("session/vote")).toEqual([]);
      });
    });
  });
});

describe("default export (the store plugin)", () => {
  let livePlugin;
  let store;
  let unsubscribe;

  // tests/unit/setup.js replaces the plugin for every other spec, so this one loads the real module
  beforeAll(async () => {
    ({ default: livePlugin } = await vi.importActual(
      "../../../src/store/socket",
    ));
  });

  // The plugin subscribes to the store for good. Installing it on a stand-in that passes everything through to the
  // app's store lets each test remove that subscription afterwards.
  const install = ({ hash = "", setup = () => {} } = {}) => {
    ({ store } = resetStore(setup));
    window.location.hash = hash;
    livePlugin({
      get state() {
        return store.state;
      },
      getters: store.getters,
      commit: (...args) => store.commit(...args),
      subscribe: (handler) => {
        unsubscribe = store.subscribe(handler);
      },
    });
  };

  // a player's connection opens once their identity has loaded
  const playerSocket = async () => {
    await vi.waitFor(() => expect(opened).toHaveLength(1));
    return lastSocket();
  };

  const hostSession = (setup = () => {}) => {
    install({
      setup: (store) => {
        addPlayers(store, 3);
        setup(store);
      },
    });
    store.commit("session/setSessionId", "game");
    lastSocket().open();
    lastSocket().sent = [];
    return lastSocket();
  };

  beforeEach(() => {
    useFakeWebSocket();
    vi.stubEnv("VITE_WSS_URL", "ws://example.test/");
    vi.useFakeTimers();
  });

  afterEach(() => {
    unsubscribe?.();
    unsubscribe = null;
    window.location.hash = "";
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  describe("joining", () => {
    it("joins the session in the link as a player, with the grimoire hidden", async () => {
      install({
        hash: "#abc",
        setup: () => localStorage.setItem("playerKey", PLAYER_KEY),
      });
      expect(store.state.session).toMatchObject({
        isSpectator: true,
        sessionId: "abc",
      });
      expect(store.state.grimoire.isPublic).toBe(false);
      expect((await playerSocket()).url).toBe(
        `ws://example.test/abc/${PLAYER_ID}`,
      );
    });

    it("doesn't connect without a session in the link", async () => {
      install();
      expect(opened).toEqual([]);
    });

    it("connects when a session is started", async () => {
      install();
      store.commit("session/setSessionId", "game");
      expect(lastSocket().url).toBe("ws://example.test/game/host");
    });

    it("leaves the session, and clears it from the link, when it is ended", async () => {
      install({ hash: "#abc" });
      const socket = await playerSocket();
      socket.open();
      store.commit("session/setSessionId", "");
      expect(socket.closedWith).toBe(1000);
      expect(window.location.hash).toBe("");
    });
  });

  describe("sending store changes", () => {
    const update = (index, property, value) => ({
      player: store.state.players.players[index],
      property,
      value,
    });

    it.each([
      ["toggleNight", () => [true], [["isNight", true]]],
      [
        "setEdition",
        () => [{ id: "bmr" }],
        [["edition", { edition: { id: "bmr" } }]],
      ],
      [
        "players/setFabled",
        () => [{ fabled: [store.state.fabled.get("angel")] }],
        [["fabled", [{ id: "angel" }]]],
      ],
      ["session/setMarkedPlayer", () => [1], [["marked", 1]]],
      ["session/setVotingSpeed", () => [2000], [["votingSpeed", 2000]]],
      [
        "session/setVoteHistoryAllowed",
        () => [false],
        [["isVoteHistoryAllowed", false]],
      ],
      ["session/clearVoteHistory", () => [], [["clearVoteHistory", null]]],
      ["session/setVoteInProgress", () => [true], [["isVoteInProgress", true]]],
      [
        "session/nomination",
        () => [{ nomination: [0, 1] }],
        [
          ["votingSpeed", 3000],
          ["nomination", [0, 1]],
        ],
      ],
      [
        "session/setNomination",
        () => [[0, 1]],
        [
          ["votingSpeed", 3000],
          ["nomination", [0, 1]],
        ],
      ],
      ["players/swap", () => [[0, 1]], [["swap", [0, 1]]]],
      ["players/move", () => [[0, 1]], [["move", [0, 1]]]],
      ["players/remove", () => [1], [["remove", 1]]],
      [
        "players/update",
        () => [update(1, "isDead", true)],
        [["player", { index: 1, property: "isDead", value: true }]],
      ],
      [
        "players/update",
        () => [update(1, "pronouns", "they/them")],
        [["pronouns", [1, "they/them"]]],
      ],
    ])("sends %s", async (mutation, payload, sent) => {
      const socket = hostSession();
      store.commit(mutation, ...payload());
      expect(socket.sent).toEqual(sent);
    });

    it.each([
      ["players/add", () => ["Dave"], 4],
      ["players/clear", () => [], 0],
      ["players/set", () => [[{ name: "Zoe", role: {}, reminders: [] }]], 1],
    ])("sends only the players after %s", async (mutation, payload, count) => {
      const socket = hostSession();
      store.commit(mutation, ...payload());
      expect(socket.sent).toEqual([
        [
          "gs",
          {
            gamestate: expect.any(Array),
            isLightweight: true,
          },
        ],
      ]);
      expect(socket.sent[0][1].gamestate).toHaveLength(count);
    });

    it("sends a vote cast here, but not one received from the session", async () => {
      const socket = hostSession((store) =>
        store.commit("session/nomination", { nomination: [0, 1] }),
      );
      store.commit("session/voteSync", [2, true]);
      store.commit("session/vote", [0, true]);
      expect(socket.sent).toEqual([["vote", [2, true]]]);
    });

    it("sends the locked vote", async () => {
      const socket = hostSession((store) =>
        store.commit("session/nomination", {
          nomination: [0, 1],
          votes: [false, false, true],
        }),
      );
      store.commit("session/lockVote");
      expect(socket.sent).toEqual([["lock", [1, false]]]);
      store.commit("session/lockVote");
      expect(socket.sent[1]).toEqual(["lock", [2, true]]);
    });

    it("hands out characters only when asked to", async () => {
      const socket = hostSession();
      socket.receive("ping", ["player2", 50], "player2");
      socket.receive("claim", [0, "player2"], "player2");
      socket.sent = [];
      store.commit("session/distributeRoles", false);
      expect(socket.sent).toEqual([]);
      store.commit("session/distributeRoles", true);
      expect(socket.sent).toEqual([
        ["direct", { player2: ["player", { index: 0, property: "role" }] }],
      ]);
    });

    it("sends a player's seat claim", async () => {
      install({
        hash: "#abc",
        setup: (store) => {
          localStorage.setItem("playerKey", PLAYER_KEY);
          addPlayers(store, 2);
        },
      });
      const socket = await playerSocket();
      socket.open();
      socket.sent = [];
      store.commit("session/claimSeat", 1);
      expect(socket.sent).toEqual([["claim", [1, PLAYER_ID]]]);
    });
  });
});
