import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Vue from "vue";
import Vuex from "vuex";
import players from "../../../../src/store/modules/players";
import session from "../../../../src/store/modules/session";

Vue.use(Vuex);

// clearRoles reads session.isSpectator, so the store needs the session module too
const createStore = () => new Vuex.Store({ modules: { players, session } });

const townsfolk = (id, nights = {}) => ({ id, team: "townsfolk", ...nights });
const traveler = (id) => ({ id, team: "traveler" });

describe("players store", () => {
  let store;

  /**
   * Add players by name, then apply extra properties to each.
   * @param list array of [name, properties]
   */
  const addPlayers = (list) => {
    list.forEach(([name, properties = {}]) => {
      store.commit("players/add", name);
      const player = store.state.players.players.at(-1);
      Object.entries(properties).forEach(([property, value]) =>
        store.commit("players/update", { player, property, value }),
      );
    });
  };

  const names = () => store.state.players.players.map(({ name }) => name);

  beforeEach(() => {
    store = createStore();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe("getters", () => {
    it("alive counts the players who are not dead", () => {
      addPlayers([["Ann"], ["Bob", { isDead: true }], ["Cat"]]);
      expect(store.getters["players/alive"]).toBe(2);
    });

    it("nonTravelers counts players without a traveler role", () => {
      addPlayers([
        ["Ann", { role: townsfolk("chef") }],
        ["Bob", { role: traveler("scapegoat") }],
        ["Cat"],
      ]);
      expect(store.getters["players/nonTravelers"]).toBe(2);
    });

    it("nonTravelers is capped at 15, the largest game size", () => {
      addPlayers(Array.from({ length: 17 }, (_, i) => [`Player ${i}`]));
      expect(store.getters["players/nonTravelers"]).toBe(15);
    });

    it("nightOrder ranks players and fabled by their place in each night", () => {
      addPlayers([
        ["Ann", { role: townsfolk("a", { firstNight: 30, otherNight: 20 }) }],
        ["Bob", { role: townsfolk("b", { firstNight: 10 }) }],
        ["Cat", { role: townsfolk("c", { firstNight: 30 }) }],
        ["Dan"],
      ]);
      const fabled = { id: "f", team: "fabled", firstNight: 5, otherNight: 25 };
      store.commit("players/setFabled", { fabled });

      const order = store.getters["players/nightOrder"];
      const [ann, bob, cat, dan] = store.state.players.players;
      // first night: fabled (5), Bob (10), Ann and Cat (30); no night order means 0
      expect(order.get(fabled)).toEqual({ first: 1, other: 2 });
      expect(order.get(bob)).toEqual({ first: 2, other: 0 });
      expect(order.get(ann)).toEqual({ first: 3, other: 1 });
      expect(order.get(cat)).toEqual({ first: 3, other: 0 });
      expect(order.get(dan)).toEqual({ first: 0, other: 0 });
    });

    it("nightOrder gives a fabled the same place as a player who wakes at the same time", () => {
      addPlayers([["Ann", { role: townsfolk("a", { firstNight: 10 }) }]]);
      // same first night position as Ann, and no other night position
      const fabled = { id: "f", team: "fabled", firstNight: 10 };
      store.commit("players/setFabled", { fabled });

      const order = store.getters["players/nightOrder"];
      expect(order.get(store.state.players.players[0])).toEqual({
        first: 1,
        other: 0,
      });
      expect(order.get(fabled)).toEqual({ first: 1, other: 0 });
    });
  });

  describe("actions", () => {
    it("randomize shuffles the seating", async () => {
      addPlayers([["Ann"], ["Bob"], ["Cat"]]);
      vi.spyOn(Math, "random")
        .mockReturnValueOnce(0.9)
        .mockReturnValueOnce(0.1)
        .mockReturnValueOnce(0.5);
      await store.dispatch("players/randomize");
      expect(names()).toEqual(["Bob", "Cat", "Ann"]);
    });

    describe("clearRoles", () => {
      beforeEach(() => {
        addPlayers([
          [
            "Ann",
            {
              id: "ann-id",
              pronouns: "she/her",
              role: townsfolk("chef"),
              reminders: [{ role: "chef", name: "Note" }],
              isDead: true,
            },
          ],
          ["Bob", { role: traveler("scapegoat"), reminders: [{}] }],
        ]);
        store.commit("players/setFabled", { fabled: { id: "fabled1" } });
        store.commit("players/setBluff", {
          index: 0,
          role: townsfolk("bluff"),
        });
      });

      it("resets the whole game for the storyteller", async () => {
        store.commit("session/setSpectator", false);
        await store.dispatch("players/clearRoles");
        const [ann, bob] = store.state.players.players;
        // name, seat id and pronouns stay; everything else starts over
        expect(ann).toEqual({
          name: "Ann",
          id: "ann-id",
          pronouns: "she/her",
          role: {},
          reminders: [],
          isDead: false,
          isVoteless: false,
        });
        expect(bob.role).toEqual({});
        expect(store.state.players.fabled).toEqual([]);
        expect(store.state.players.bluffs).toEqual([]);
      });

      it("clears a player's own notes but keeps travelers, who are public", async () => {
        store.commit("session/setSpectator", true);
        await store.dispatch("players/clearRoles");
        const [ann, bob] = store.state.players.players;
        expect(ann.role).toEqual({});
        expect(ann.reminders).toEqual([]);
        expect(ann.isDead).toBe(true);
        expect(bob.role).toEqual(traveler("scapegoat"));
        expect(bob.reminders).toEqual([]);
        expect(store.state.players.fabled).toEqual([{ id: "fabled1" }]);
        expect(store.state.players.bluffs).toEqual([]);
      });
    });
  });

  describe("mutations", () => {
    it("add creates a player with default values", () => {
      store.commit("players/add", "Ann");
      expect(store.state.players.players).toEqual([
        {
          name: "Ann",
          id: "",
          role: {},
          reminders: [],
          isVoteless: false,
          isDead: false,
          pronouns: "",
        },
      ]);
    });

    it("update changes one property of a player", () => {
      addPlayers([["Ann"]]);
      const [ann] = store.state.players.players;
      store.commit("players/update", {
        player: ann,
        property: "isDead",
        value: true,
      });
      expect(store.state.players.players[0].isDead).toBe(true);
    });

    it("update ignores a player who is not in the game", () => {
      addPlayers([["Ann"]]);
      const stranger = { name: "Zed" };
      store.commit("players/update", {
        player: stranger,
        property: "name",
        value: "X",
      });
      expect(names()).toEqual(["Ann"]);
      expect(stranger.name).toBe("Zed");
    });

    it("remove takes a player out by seat", () => {
      addPlayers([["Ann"], ["Bob"], ["Cat"]]);
      store.commit("players/remove", 1);
      expect(names()).toEqual(["Ann", "Cat"]);
    });

    it("swap exchanges two seats", () => {
      addPlayers([["Ann"], ["Bob"], ["Cat"]]);
      store.commit("players/swap", [0, 2]);
      expect(names()).toEqual(["Cat", "Bob", "Ann"]);
    });

    it("move puts a player in another seat and shifts the rest", () => {
      addPlayers([["Ann"], ["Bob"], ["Cat"]]);
      store.commit("players/move", [0, 2]);
      expect(names()).toEqual(["Bob", "Cat", "Ann"]);
    });

    it("set replaces all players, and clears them when given nothing", () => {
      store.commit("players/set", [{ name: "Ann" }]);
      expect(names()).toEqual(["Ann"]);
      store.commit("players/set");
      expect(store.state.players.players).toEqual([]);
    });

    it("clear removes players, bluffs and fabled", () => {
      addPlayers([["Ann"]]);
      store.commit("players/setBluff", { index: 0, role: townsfolk("chef") });
      store.commit("players/setFabled", { fabled: { id: "fabled1" } });
      store.commit("players/clear");
      expect(store.state.players).toEqual({
        players: [],
        bluffs: [],
        fabled: [],
      });
    });

    it("setBluff fills the bluff slots in order", () => {
      ["chef", "empath", "monk"].forEach((id, index) =>
        store.commit("players/setBluff", { index, role: townsfolk(id) }),
      );
      expect(store.state.players.bluffs.map(({ id }) => id)).toEqual([
        "chef",
        "empath",
        "monk",
      ]);
    });

    it.each([1, 2])(
      "setBluff keeps earlier slots empty before slot %i",
      (index) => {
        const role = townsfolk("chef");
        store.commit("players/setBluff", { index, role });

        expect(store.state.players.bluffs).toEqual([
          ...Array.from({ length: index }, () => ({})),
          role,
        ]);
      },
    );

    it("restores empty earlier bluff slots after a reload", () => {
      const role = townsfolk("chef");
      const createPersistedStore = () =>
        new Vuex.Store({
          state: { roles: new Map([[role.id, role]]) },
          modules: { players, session },
          plugins: [require("../../../../src/store/persistence")],
        });

      localStorage.removeItem("bluffs");
      try {
        const beforeReload = createPersistedStore();
        beforeReload.commit("players/setBluff", { index: 2, role });

        const afterReload = createPersistedStore();
        expect(afterReload.state.players.bluffs).toEqual([{}, {}, role]);
      } finally {
        localStorage.removeItem("bluffs");
      }
    });

    it("setBluff replaces the bluff in an existing slot", () => {
      ["chef", "empath", "monk"].forEach((id, index) =>
        store.commit("players/setBluff", { index, role: townsfolk(id) }),
      );
      store.commit("players/setBluff", { index: 1, role: townsfolk("mayor") });
      expect(store.state.players.bluffs.map(({ id }) => id)).toEqual([
        "chef",
        "mayor",
        "monk",
      ]);
    });

    it("setBluff clears all bluffs without an index", () => {
      store.commit("players/setBluff", { index: 0, role: townsfolk("chef") });
      store.commit("players/setBluff");
      expect(store.state.players.bluffs).toEqual([]);
    });

    describe("setFabled", () => {
      it("adds a single fabled", () => {
        store.commit("players/setFabled", { fabled: { id: "a" } });
        store.commit("players/setFabled", { fabled: { id: "b" } });
        expect(store.state.players.fabled).toEqual([{ id: "a" }, { id: "b" }]);
      });

      it("replaces all fabled when given a list", () => {
        store.commit("players/setFabled", { fabled: { id: "a" } });
        store.commit("players/setFabled", { fabled: [{ id: "b" }] });
        expect(store.state.players.fabled).toEqual([{ id: "b" }]);
      });

      it("removes a fabled by index", () => {
        store.commit("players/setFabled", {
          fabled: [{ id: "a" }, { id: "b" }],
        });
        store.commit("players/setFabled", { index: 0 });
        expect(store.state.players.fabled).toEqual([{ id: "b" }]);
      });

      it("does nothing without an index or fabled", () => {
        store.commit("players/setFabled", { fabled: [{ id: "a" }] });
        store.commit("players/setFabled");
        expect(store.state.players.fabled).toEqual([{ id: "a" }]);
      });
    });
  });
});
