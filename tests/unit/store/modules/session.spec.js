import { beforeEach, describe, expect, it } from "vitest";
import { createStore as createVuexStore } from "vuex";
import session from "../../../../src/store/modules/session";

const createStore = () => createVuexStore({ modules: { session } });

describe("session store", () => {
  let store;

  beforeEach(() => {
    store = createStore();
  });

  describe("setSessionId", () => {
    it("lowercases, removes non-alphanumeric characters and keeps 20 characters", () => {
      store.commit("session/setSessionId", "AB-cd 12_34xyzQ 5678-90abcdefgh");
      expect(store.state.session.sessionId).toBe("abcd1234xyzq567890ab");
    });

    it("keeps a whole session id made by hosting", () => {
      store.commit("session/setSessionId", "2c0980abfb3e1ca8a252");
      expect(store.state.session.sessionId).toBe("2c0980abfb3e1ca8a252");
    });

    it("accepts an empty id, which ends the session", () => {
      store.commit("session/setSessionId", "abc");
      store.commit("session/setSessionId", "");
      expect(store.state.session.sessionId).toBe("");
    });
  });

  describe("vote", () => {
    it("is ignored when there is no nomination", () => {
      store.commit("session/vote", [0, true]);
      expect(store.state.session.votes).toEqual([]);
    });

    it("sets the vote for a seat during a nomination", () => {
      store.commit("session/nomination", { nomination: [0, 1] });
      store.commit("session/vote", [2, true]);
      expect(store.state.session.votes[2]).toBe(true);
    });

    it("toggles the vote when no value is given", () => {
      store.commit("session/nomination", { nomination: [0, 1] });
      store.commit("session/vote", [2]);
      expect(store.state.session.votes[2]).toBe(true);
      store.commit("session/vote", [2]);
      expect(store.state.session.votes[2]).toBe(false);
    });
  });

  describe("lockVote", () => {
    it("advances the lock by one by default", () => {
      store.commit("session/lockVote");
      store.commit("session/lockVote");
      expect(store.state.session.lockedVote).toBe(2);
    });

    it("sets the lock to an explicit value", () => {
      store.commit("session/lockVote", 5);
      expect(store.state.session.lockedVote).toBe(5);
    });
  });
});
