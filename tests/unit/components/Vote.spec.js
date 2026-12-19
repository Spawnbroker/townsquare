import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mountComponent } from "../helpers/mount";
import Vote from "../../../src/components/Vote.vue";

// Alice (seat 0) nominates Carol (seat 2), so votes are counted from Dave (seat 3) around to Carol.
const NAMES = ["Alice", "Bob", "Carol", "Dave", "Eve"];
const SPEED = 3000;

const mountVote = ({ spectator = false, setup = () => {} } = {}) =>
  mountComponent(Vote, {
    setupStore: (store) => {
      NAMES.forEach((name) => store.commit("players/add", name));
      store.commit("session/setSpectator", spectator);
      store.commit("session/nomination", { nomination: [0, 2] });
      setup(store);
    },
  });

const playerAt = (store, index) => store.state.players.players[index];

const update = (store, index, property, value) =>
  store.commit("players/update", {
    player: playerAt(store, index),
    property,
    value,
  });

const votesFor =
  (...seats) =>
  (store) =>
    seats.forEach((seat) => store.commit("session/voteSync", [seat, true]));

const text = (wrapper) => wrapper.find(".overlay").text().replace(/\s+/g, " ");

const buttons = (wrapper, group = ".button-group") =>
  wrapper.findAll(`${group} .button`).wrappers.map((button) => button.text());

const button = (wrapper, label) =>
  wrapper.findAll(".button").wrappers.find((b) => b.text() === label);

const click = async (wrapper, label) => {
  await button(wrapper, label).trigger("click");
};

const icon = (wrapper, name) => wrapper.find(`.icon-stub[data-icon="${name}"]`);

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
});

describe("Vote", () => {
  describe("summary", () => {
    it("shows who nominated whom", () => {
      const { wrapper } = mountVote();
      expect(text(wrapper)).toMatch(/^Alice nominated Carol!/);
    });

    it.each([
      [[], "0 votes"],
      [[3], "1 vote"],
      [[3, 0], "2 votes"],
    ])("counts the votes from seats %j as %s in favor", (seats, count) => {
      const { wrapper } = mountVote({ setup: votesFor(...seats) });
      expect(text(wrapper)).toContain(`${count} in favor`);
    });

    it("only counts votes the vote has already passed", () => {
      const { wrapper } = mountVote({
        setup: (store) => {
          votesFor(3, 1)(store);
          store.commit("session/lockVote", 2);
        },
      });
      expect(text(wrapper)).toContain("1 vote in favor");
    });

    it("sets the majority at half the living players for an execution", () => {
      const { wrapper } = mountVote({
        setup: (store) => {
          update(store, 4, "isDead", true);
          update(store, 3, "isDead", true);
        },
      });
      expect(text(wrapper)).toContain("(majority is 2)");
    });

    it("sets the majority at half of all players for an exile", () => {
      const { wrapper } = mountVote({
        setup: (store) => {
          update(store, 2, "role", { id: "beggar", team: "traveler" });
          update(store, 4, "isDead", true);
          update(store, 3, "isDead", true);
        },
      });
      expect(text(wrapper)).toContain("(majority is 3)");
    });

    it("points the arrows at the nominator and at the seat being counted", () => {
      const { wrapper } = mountVote({
        setup: (store) => store.commit("session/lockVote", 1),
      });
      expect(wrapper.find(".nominator").attributes("style")).toBe(
        "transform: rotate(0deg); transition-duration: 2900ms;",
      );
      expect(wrapper.find(".nominee").attributes("style")).toBe(
        "transform: rotate(216deg); transition-duration: 2900ms;",
      );
    });
  });

  describe("storyteller controls", () => {
    it("offers to start the vote, close it or mark the nominee", () => {
      const { wrapper } = mountVote();
      expect(text(wrapper)).toContain("Time per player: 3s");
      expect(buttons(wrapper)).toEqual([
        "Countdown",
        "Start",
        "Close",
        "Mark for execution",
        "Clear mark",
      ]);
    });

    it("doesn't offer to mark a traveler for execution", () => {
      const { wrapper } = mountVote({
        setup: (store) =>
          update(store, 2, "role", { id: "beggar", team: "traveler" }),
      });
      expect(wrapper.find(".mark").exists()).toBe(false);
    });

    it.each([
      ["plus-circle", 3500],
      ["minus-circle", 2500],
    ])("changes the time per player with %s", async (name, speed) => {
      const { wrapper, mutations } = mountVote();
      await icon(wrapper, name).trigger("mousedown");
      expect(mutations).toEqual([
        { type: "session/setVotingSpeed", payload: speed },
      ]);
      expect(text(wrapper)).toContain(`Time per player: ${speed / 1000}s`);
    });

    it("doesn't lower the time per player to zero", async () => {
      const { wrapper, mutations } = mountVote({
        setup: (store) => store.commit("session/setVotingSpeed", 500),
      });
      await icon(wrapper, "minus-circle").trigger("mousedown");
      expect(mutations).toEqual([]);
    });

    it("counts one seat per interval once started, then ends the vote", async () => {
      const { wrapper, store, mutations } = mountVote();
      await click(wrapper, "Start");
      expect(mutations).toEqual([
        { type: "session/lockVote", payload: 1 },
        { type: "session/setVoteInProgress", payload: true },
      ]);
      vi.advanceTimersByTime(SPEED * NAMES.length);
      expect(mutations.slice(2)).toEqual([
        ...NAMES.map(() => ({ type: "session/lockVote", payload: undefined })),
        { type: "session/setVoteInProgress", payload: false },
      ]);
      expect(store.state.session.lockedVote).toBe(NAMES.length + 1);
      vi.advanceTimersByTime(SPEED * 2);
      expect(mutations).toHaveLength(2 + NAMES.length + 1);
    });

    it("offers to restart a vote that has been counted", async () => {
      const { wrapper } = mountVote({
        setup: (store) => store.commit("session/lockVote", 6),
      });
      expect(buttons(wrapper)).toContain("Restart");
      expect(text(wrapper)).not.toContain("Time per player");
    });

    it("counts down before starting the vote", async () => {
      const { wrapper, mutations } = mountVote();
      await click(wrapper, "Countdown");
      expect(mutations).toEqual([
        { type: "session/lockVote", payload: 0 },
        { type: "session/setVoteInProgress", payload: true },
      ]);
      expect(wrapper.find(".countdown").exists()).toBe(true);
      vi.advanceTimersByTime(4000);
      expect(mutations.slice(2)).toEqual([
        { type: "session/lockVote", payload: 1 },
        { type: "session/setVoteInProgress", payload: true },
      ]);
    });

    it("offers to pause, reset or close a vote in progress", async () => {
      const { wrapper } = mountVote();
      await click(wrapper, "Start");
      expect(buttons(wrapper, ".button-group:not(.mark)")).toEqual([
        "Pause",
        "Reset",
        "Close",
      ]);
      expect(text(wrapper)).not.toContain("Time per player");
    });

    it("pauses and resumes the count", async () => {
      const { wrapper, store } = mountVote();
      await click(wrapper, "Start");
      vi.advanceTimersByTime(SPEED);
      await click(wrapper, "Pause");
      expect(button(wrapper, "Resume")).toBeDefined();
      vi.advanceTimersByTime(SPEED * 3);
      expect(store.state.session.lockedVote).toBe(2);
      await click(wrapper, "Resume");
      vi.advanceTimersByTime(SPEED);
      expect(store.state.session.lockedVote).toBe(3);
    });

    it("ends a resumed vote after the last seat", async () => {
      const { wrapper, store, mutations } = mountVote();
      await click(wrapper, "Start");
      await click(wrapper, "Pause");
      await click(wrapper, "Resume");
      vi.advanceTimersByTime(SPEED * NAMES.length);
      expect(store.state.session.isVoteInProgress).toBe(false);
      expect(mutations.at(-1)).toEqual({
        type: "session/setVoteInProgress",
        payload: false,
      });
      const count = mutations.length;
      vi.advanceTimersByTime(SPEED * 2);
      expect(mutations).toHaveLength(count);
    });

    it("can't pause during the countdown", async () => {
      const { wrapper } = mountVote();
      await click(wrapper, "Countdown");
      expect(button(wrapper, "Pause").classes()).toContain("disabled");
    });

    it("resets the vote and stops counting", async () => {
      const { wrapper, store, mutations } = mountVote();
      await click(wrapper, "Start");
      vi.advanceTimersByTime(SPEED);
      mutations.length = 0;
      await click(wrapper, "Reset");
      expect(mutations).toEqual([
        { type: "session/setVoteInProgress", payload: false },
        { type: "session/lockVote", payload: 0 },
      ]);
      vi.advanceTimersByTime(SPEED * 2);
      expect(store.state.session.lockedVote).toBe(0);
    });

    it("closes the vote, recording it in the history", async () => {
      // like App, which only shows the vote while there is a nomination
      const App = {
        components: { Vote },
        template: `<div><Vote v-if="$store.state.session.nomination" /></div>`,
      };
      const { wrapper, store, mutations } = mountComponent(App, {
        setupStore: (store) => {
          NAMES.forEach((name) => store.commit("players/add", name));
          store.commit("session/nomination", { nomination: [0, 2] });
        },
      });
      await click(wrapper, "Start");
      mutations.length = 0;
      await click(wrapper, "Close");
      expect(mutations).toEqual([
        { type: "session/addHistory", payload: store.state.players.players },
        { type: "session/nomination", payload: undefined },
      ]);
      expect(wrapper.findComponent(Vote).exists()).toBe(false);
      vi.advanceTimersByTime(SPEED * 2);
      expect(mutations).toHaveLength(2);
    });

    it("marks the nominee for execution", async () => {
      const { wrapper, mutations } = mountVote();
      await click(wrapper, "Mark for execution");
      expect(mutations).toEqual([
        { type: "session/setMarkedPlayer", payload: 2 },
      ]);
      expect(button(wrapper, "Mark for execution").classes()).toContain(
        "disabled",
      );
    });

    it("clears the mark", async () => {
      const { wrapper, mutations } = mountVote({
        setup: (store) => store.commit("session/setMarkedPlayer", 2),
      });
      await click(wrapper, "Clear mark");
      expect(mutations).toEqual([
        { type: "session/setMarkedPlayer", payload: -1 },
      ]);
    });
  });

  describe("player controls", () => {
    const seatedAt =
      (seat, more = () => {}) =>
      (store) => {
        store.commit("session/setPlayerId", "me");
        update(store, seat, "id", "me");
        more(store);
      };

    it("asks spectators without a seat to claim one", () => {
      const { wrapper } = mountVote({
        spectator: true,
        setup: (store) => store.commit("session/setPlayerId", "me"),
      });
      expect(text(wrapper)).toContain("Please claim a seat to vote.");
      expect(buttons(wrapper)).toEqual([]);
    });

    it("lets a seated player raise or lower their hand", () => {
      const { wrapper } = mountVote({ spectator: true, setup: seatedAt(1) });
      expect(text(wrapper)).toContain("3 seconds between votes");
      expect(buttons(wrapper)).toEqual(["Hand DOWN", "Hand UP"]);
      expect(button(wrapper, "Hand DOWN").classes()).toContain("disabled");
    });

    it("raises the player's hand", async () => {
      const { wrapper, mutations } = mountVote({
        spectator: true,
        setup: seatedAt(1),
      });
      await click(wrapper, "Hand UP");
      expect(mutations).toEqual([
        { type: "session/voteSync", payload: [1, true] },
      ]);
      expect(button(wrapper, "Hand UP").classes()).toContain("disabled");
    });

    it("lowers a raised hand", async () => {
      const { wrapper, mutations } = mountVote({
        spectator: true,
        setup: seatedAt(1, votesFor(1)),
      });
      await click(wrapper, "Hand DOWN");
      expect(mutations).toEqual([
        { type: "session/voteSync", payload: [1, false] },
      ]);
    });

    it("ignores a hand that is already in that position", async () => {
      const { wrapper, mutations } = mountVote({
        spectator: true,
        setup: seatedAt(1),
      });
      await click(wrapper, "Hand DOWN");
      expect(mutations).toEqual([]);
    });

    it("stops offering a vote once the count has passed the player", () => {
      const { wrapper } = mountVote({
        spectator: true,
        setup: seatedAt(3, (store) => store.commit("session/lockVote", 2)),
      });
      expect(buttons(wrapper)).toEqual([]);
      expect(text(wrapper)).not.toContain("Please claim a seat");
    });

    it("doesn't let a dead player without a ghost vote vote on an execution", () => {
      const { wrapper } = mountVote({
        spectator: true,
        setup: seatedAt(1, (store) => update(store, 1, "isVoteless", true)),
      });
      expect(buttons(wrapper)).toEqual([]);
    });

    it("lets a dead player without a ghost vote vote on an exile", () => {
      const { wrapper } = mountVote({
        spectator: true,
        setup: seatedAt(1, (store) => {
          update(store, 1, "isVoteless", true);
          update(store, 2, "role", { id: "beggar", team: "traveler" });
        }),
      });
      expect(buttons(wrapper)).toEqual(["Hand DOWN", "Hand UP"]);
    });
  });
});
