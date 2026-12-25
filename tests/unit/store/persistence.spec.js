import { beforeEach, describe, expect, it, vi } from "vitest";

// The persistence plugin loads saved data when the store is created, like a page load. Importing a fresh copy of the
// store module creates a new store, so each call is a reload that keeps whatever is in localStorage.
const reload = async () => {
  vi.resetModules();
  const { default: store } = await import("../../../src/store");
  return store;
};

const saved = (key) => JSON.parse(localStorage.getItem(key));

const customScript = (store) => {
  store.commit("setCustomRoles", [
    { id: "imp" },
    {
      id: "mycustom",
      name: "My Custom",
      ability: "Does things.",
      team: "townsfolk",
    },
    { id: "myfabled", name: "My Fabled", ability: "Watches.", team: "fabled" },
  ]);
  store.commit("setEdition", { id: "custom", name: "Mine" });
};

const setRole = (store, index, roleId) =>
  store.commit("players/update", {
    player: store.state.players.players[index],
    property: "role",
    value:
      store.state.roles.get(roleId) || store.getters.rolesJSONbyId.get(roleId),
  });

beforeEach(() => {
  localStorage.clear();
  window.location.hash = "";
});

describe("persistence", () => {
  describe("settings", () => {
    it.each([
      [
        "the background",
        (store) => store.commit("setBackground", "https://example.com/bg.jpg"),
        (store) => store.commit("setBackground", ""),
        ({ grimoire }) => grimoire.background,
        "https://example.com/bg.jpg",
        "",
      ],
      [
        "muting",
        (store) => store.commit("toggleMuted", true),
        (store) => store.commit("toggleMuted", false),
        ({ grimoire }) => grimoire.isMuted,
        true,
        false,
      ],
      [
        "turning off animations",
        (store) => store.commit("toggleStatic", true),
        (store) => store.commit("toggleStatic", false),
        ({ grimoire }) => grimoire.isStatic,
        true,
        false,
      ],
      [
        "allowing custom images",
        (store) => store.commit("toggleImageOptIn", true),
        (store) => store.commit("toggleImageOptIn", false),
        ({ grimoire }) => grimoire.isImageOptIn,
        true,
        false,
      ],
      [
        "the zoom",
        (store) => store.commit("setZoom", 2.5),
        (store) => store.commit("setZoom", 0),
        ({ grimoire }) => grimoire.zoom,
        2.5,
        0,
      ],
      [
        "hiding the grimoire",
        (store) => store.commit("toggleGrimoire", false),
        (store) => store.commit("toggleGrimoire", true),
        ({ grimoire }) => grimoire.isPublic,
        false,
        true,
      ],
    ])(
      "remembers %s, and forgets it when switched back",
      async (_, change, undo, read, changed, original) => {
        const store = await reload();
        change(store);
        expect(read((await reload()).state)).toBe(changed);

        undo(await reload());
        expect(localStorage.length).toBe(0);
        expect(read((await reload()).state)).toBe(original);
      },
    );

    it("names the page after the view", async () => {
      const store = await reload();
      store.commit("toggleGrimoire", false);
      expect(document.title).toBe("Blood on the Clocktower Grimoire");
      store.commit("toggleGrimoire", true);
      expect(document.title).toBe("Blood on the Clocktower Town Square");
      store.commit("toggleGrimoire", false);
      document.title = "";
      await reload();
      expect(document.title).toBe("Blood on the Clocktower Grimoire");
    });
  });

  describe("scripts", () => {
    it("remembers an official edition", async () => {
      (await reload()).commit("setEdition", { id: "bmr" });
      const store = await reload();
      expect(store.state.edition.id).toBe("bmr");
      expect(store.state.roles.has("pukka")).toBe(true);
    });

    it("remembers a custom script and its characters", async () => {
      customScript(await reload());
      const store = await reload();
      expect(store.state.edition).toMatchObject({ id: "custom", name: "Mine" });
      expect([...store.state.roles.keys()].sort()).toEqual(["imp", "mycustom"]);
      expect(store.state.roles.get("mycustom")).toMatchObject({
        name: "My Custom",
        ability: "Does things.",
      });
      expect(store.state.fabled.get("myfabled").name).toBe("My Fabled");
    });

    it("forgets a custom script's characters after switching to an official edition", async () => {
      customScript(await reload());
      (await reload()).commit("setEdition", { id: "tb" });
      expect(localStorage.getItem("roles")).toBeNull();
      const store = await reload();
      expect(store.state.edition.id).toBe("tb");
      expect(store.state.roles.has("mycustom")).toBe(false);
    });

    it("forgets the characters of an emptied script", async () => {
      customScript(await reload());
      (await reload()).commit("setCustomRoles", []);
      expect(localStorage.getItem("roles")).toBeNull();
    });
  });

  describe("the game", () => {
    it("remembers bluffs, including empty slots before them", async () => {
      const before = await reload();
      before.commit("players/setBluff", {
        index: 2,
        role: before.state.roles.get("chef"),
      });
      const store = await reload();
      expect(store.state.players.bluffs).toEqual([
        {},
        {},
        store.state.roles.get("chef"),
      ]);
    });

    it("remembers official fabled by id and custom ones in full", async () => {
      const before = await reload();
      before.commit("players/setFabled", {
        fabled: [
          before.state.fabled.get("angel"),
          { id: "loose", name: "Loose Fabled", isCustom: true },
        ],
      });
      expect(saved("fabled")).toEqual([
        { id: "angel" },
        { id: "loose", name: "Loose Fabled", isCustom: true },
      ]);
      const store = await reload();
      expect(store.state.players.fabled).toEqual([
        store.state.fabled.get("angel"),
        { id: "loose", name: "Loose Fabled", isCustom: true },
      ]);
    });

    it("remembers the players, saving only their characters' ids", async () => {
      const before = await reload();
      ["Alice", "Bob", "Carol"].forEach((name) =>
        before.commit("players/add", name),
      );
      setRole(before, 0, "imp");
      setRole(before, 1, "bishop");
      const [alice, bob] = before.state.players.players;
      before.commit("players/update", {
        player: alice,
        property: "reminders",
        value: [{ role: "imp", name: "Dead" }],
      });
      before.commit("players/update", {
        player: bob,
        property: "isDead",
        value: true,
      });
      before.commit("players/update", {
        player: bob,
        property: "pronouns",
        value: "he/him",
      });
      expect(saved("players").map(({ role }) => role)).toEqual([
        "imp",
        "bishop",
        {},
      ]);

      const store = await reload();
      const players = store.state.players.players;
      expect(players.map(({ name }) => name)).toEqual([
        "Alice",
        "Bob",
        "Carol",
      ]);
      expect(players[0].role).toEqual(store.state.roles.get("imp"));
      expect(players[0].reminders).toEqual([{ role: "imp", name: "Dead" }]);
      expect(players[1].role).toEqual(
        store.getters.rolesJSONbyId.get("bishop"),
      );
      expect(players[1]).toMatchObject({ isDead: true, pronouns: "he/him" });
      expect(players[2].role).toEqual({});
    });

    it("restores players' custom characters", async () => {
      const before = await reload();
      customScript(before);
      before.commit("players/add", "Alice");
      setRole(before, 0, "mycustom");
      const store = await reload();
      expect(store.state.players.players[0].role.name).toBe("My Custom");
    });

    it.each([
      ["swapping", (store) => store.commit("players/swap", [0, 1])],
      ["moving", (store) => store.commit("players/move", [0, 1])],
    ])("remembers %s seats", async (_, change) => {
      const before = await reload();
      ["Alice", "Bob"].forEach((name) => before.commit("players/add", name));
      change(before);
      const store = await reload();
      expect(store.state.players.players.map(({ name }) => name)).toEqual([
        "Bob",
        "Alice",
      ]);
    });

    it.each([
      [
        "the last player is removed",
        (store) => store.commit("players/remove", 0),
      ],
      ["the players are cleared", (store) => store.commit("players/clear")],
      ["the players are set to none", (store) => store.commit("players/set")],
    ])("forgets the players when %s", async (_, change) => {
      const before = await reload();
      before.commit("players/add", "Alice");
      change(before);
      expect(localStorage.getItem("players")).toBeNull();
      expect((await reload()).state.players.players).toEqual([]);
    });
  });

  describe("the session", () => {
    it("remembers the player's id", async () => {
      (await reload()).commit("session/setPlayerId", "player1");
      expect((await reload()).state.session.playerId).toBe("player1");
      (await reload()).commit("session/setPlayerId", "");
      expect(localStorage.getItem("playerId")).toBeNull();
    });

    it.each([
      ["a player", true],
      ["the host", false],
    ])("rejoins the last session as %s", async (_, isSpectator) => {
      const before = await reload();
      before.commit("session/setSpectator", isSpectator);
      before.commit("session/setSessionId", "abc");
      const { session } = (await reload()).state;
      expect(session).toMatchObject({ isSpectator, sessionId: "abc" });
    });

    it("doesn't rejoin when the link names a session", async () => {
      (await reload()).commit("session/setSessionId", "abc");
      window.location.hash = "#other";
      expect((await reload()).state.session.sessionId).toBe("");
    });

    it("forgets a session that was left", async () => {
      const before = await reload();
      before.commit("session/setSessionId", "abc");
      before.commit("session/setSessionId", "");
      expect(localStorage.getItem("session")).toBeNull();
      expect((await reload()).state.session.sessionId).toBe("");
    });
  });

  describe("corrupt saved data", () => {
    it.each(["roles", "edition", "bluffs", "fabled", "players", "session"])(
      "starts with the defaults when the saved %s can't be read",
      async (key) => {
        localStorage.setItem(key, "{not json");
        localStorage.setItem("muted", "1");
        const store = await reload();
        expect(store.state.grimoire.isMuted).toBe(true);
        expect(store.state.edition.id).toBe("tb");
        expect(store.state.players.players).toEqual([]);
        expect(store.state.session.sessionId).toBe("");
      },
    );

    it("still restores the items that can be read", async () => {
      localStorage.setItem("players", "{not json");
      localStorage.setItem("edition", JSON.stringify({ id: "bmr" }));
      localStorage.setItem("bluffs", JSON.stringify(["pukka"]));
      const store = await reload();
      expect(store.state.edition.id).toBe("bmr");
      expect(store.state.players.bluffs).toEqual([
        store.state.roles.get("pukka"),
      ]);
      expect(store.state.players.players).toEqual([]);
    });
  });
});
