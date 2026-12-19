import { describe, expect, it } from "vitest";
import Vue from "vue";
import Vuex from "vuex";
import players from "../../../src/store/modules/players";
import session from "../../../src/store/modules/session";
import persistence from "../../../src/store/persistence";

Vue.use(Vuex);

describe("persistence", () => {
  it("restores empty earlier bluff slots after a reload", () => {
    const role = { id: "chef", team: "townsfolk" };
    const createPersistedStore = () =>
      new Vuex.Store({
        state: { roles: new Map([[role.id, role]]) },
        modules: { players, session },
        plugins: [persistence],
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
});
