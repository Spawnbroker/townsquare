import { afterEach, describe, expect, it, vi } from "vitest";
import { mountComponent } from "../../helpers/mount";
import VoteHistoryModal from "../../../../src/components/modals/VoteHistoryModal.vue";

afterEach(() => {
  vi.useRealTimers();
});

const NAMES = ["Alice", "Bob", "Carol", "Dave", "Eve"];

const recordVote = (store, { nominator, nominee, voters, at }) => {
  if (at) vi.setSystemTime(at);
  const { players } = store.state.players;
  const index = (name) => NAMES.indexOf(name);
  store.commit("session/nomination", {
    nomination: [index(nominator), index(nominee)],
    votes: NAMES.map((name) => voters.includes(name)),
    lockedVote: players.length + 1,
  });
  store.commit("session/addHistory", players);
  store.commit("session/nomination");
};

const mountHistory = ({ open = true, setup = () => {} } = {}) => {
  vi.useFakeTimers({ toFake: ["Date"] });
  return mountComponent(VoteHistoryModal, {
    setupStore: (store) => {
      NAMES.forEach((name) => store.commit("players/add", name));
      if (open) store.commit("toggleModal", "voteHistory");
      setup(store);
    },
  });
};

const spectator = (store) => store.commit("session/setSpectator", true);

const rows = (wrapper) =>
  wrapper
    .findAll("tbody tr")
    .wrappers.map((tr) =>
      tr.findAll("td").wrappers.map((td) => td.text().replace(/\s+/g, " ")),
    );

const option = (wrapper, text) =>
  wrapper
    .findAll(".option")
    .wrappers.find((element) => element.text() === text);

describe("VoteHistoryModal", () => {
  describe("visibility", () => {
    it("is hidden until opened", () => {
      const { wrapper } = mountHistory({ open: false });
      expect(wrapper.find(".vote-history").exists()).toBe(false);
    });

    it("closes from the dialog's close button", async () => {
      const { wrapper, mutations } = mountHistory();
      await wrapper
        .find('.icon-stub[data-icon="times-circle"]')
        .trigger("click");
      expect(mutations).toEqual([
        { type: "toggleModal", payload: "voteHistory" },
      ]);
    });
  });

  describe("history", () => {
    it("is empty before any vote", () => {
      const { wrapper } = mountHistory();
      expect(
        wrapper.findAll("thead td").wrappers.map((td) => td.text()),
      ).toEqual([
        "Time",
        "Nominator",
        "Nominee",
        "Type",
        "Votes",
        "Majority",
        "Voters",
      ]);
      expect(rows(wrapper)).toEqual([]);
    });

    it("lists each completed vote in order", () => {
      const { wrapper } = mountHistory({
        setup: (store) => {
          recordVote(store, {
            nominator: "Alice",
            nominee: "Bob",
            voters: ["Alice", "Carol", "Eve"],
            at: new Date(2026, 0, 1, 9, 5),
          });
          recordVote(store, {
            nominator: "Carol",
            nominee: "Dave",
            voters: ["Carol"],
            at: new Date(2026, 0, 1, 21, 30),
          });
        },
      });
      expect(rows(wrapper)).toEqual([
        ["09:05", "Alice", "Bob", "Execution", "3", "3", "Alice, Carol, Eve"],
        ["21:30", "Carol", "Dave", "Execution", "1", "3", "Carol"],
      ]);
    });

    it("marks whether each vote reached the majority", () => {
      const { wrapper } = mountHistory({
        setup: (store) => {
          recordVote(store, {
            nominator: "Alice",
            nominee: "Bob",
            voters: ["Alice", "Carol", "Eve"],
          });
          recordVote(store, {
            nominator: "Carol",
            nominee: "Dave",
            voters: ["Carol", "Eve"],
          });
        },
      });
      const majorityIcons = wrapper
        .findAll("tbody tr")
        .wrappers.map((tr) =>
          tr.findAll("td").at(5).find(".icon-stub").attributes("data-icon"),
        );
      expect(majorityIcons).toEqual(["check-square", "square"]);
    });

    it("shows exiles of travelers", () => {
      const { wrapper } = mountHistory({
        setup: (store) => {
          store.commit("players/update", {
            player: store.state.players.players[1],
            property: "role",
            value: store.state.roles.get("thief"),
          });
          recordVote(store, {
            nominator: "Alice",
            nominee: "Bob",
            voters: ["Alice"],
          });
        },
      });
      expect(rows(wrapper)[0][3]).toBe("Exile");
    });
  });

  describe("for the storyteller", () => {
    it("toggles whether players can see the history", async () => {
      const { wrapper, store } = mountHistory();
      const accessible = () =>
        option(wrapper, "Accessible to players")
          .find(".icon-stub")
          .attributes("data-icon");
      expect(accessible()).toBe("check-square");
      await option(wrapper, "Accessible to players").trigger("click");
      expect(store.state.session.isVoteHistoryAllowed).toBe(false);
      expect(accessible()).toBe("square");
      await option(wrapper, "Accessible to players").trigger("click");
      expect(store.state.session.isVoteHistoryAllowed).toBe(true);
    });

    it("clears the history for everyone", async () => {
      const { wrapper, mutations } = mountHistory({
        setup: (store) =>
          recordVote(store, {
            nominator: "Alice",
            nominee: "Bob",
            voters: ["Alice"],
          }),
      });
      await option(wrapper, "Clear for everyone").trigger("click");
      expect(mutations).toEqual([
        { type: "session/clearVoteHistory", payload: undefined },
      ]);
      expect(rows(wrapper)).toEqual([]);
    });

    it("has no separate clear icon", () => {
      const { wrapper } = mountHistory();
      expect(wrapper.find(".clear").exists()).toBe(false);
    });
  });

  describe("for players", () => {
    it("shows the history without the storyteller's options", () => {
      const { wrapper } = mountHistory({
        setup: (store) => {
          recordVote(store, {
            nominator: "Alice",
            nominee: "Bob",
            voters: ["Alice"],
          });
          spectator(store);
        },
      });
      expect(wrapper.find(".options").exists()).toBe(false);
      expect(rows(wrapper)).toHaveLength(1);
    });

    it("lets a player clear their own copy", async () => {
      const { wrapper, mutations } = mountHistory({
        setup: (store) => {
          recordVote(store, {
            nominator: "Alice",
            nominee: "Bob",
            voters: ["Alice"],
          });
          spectator(store);
        },
      });
      await wrapper.find(".clear").trigger("click");
      expect(mutations).toEqual([
        { type: "session/clearVoteHistory", payload: undefined },
      ]);
      expect(rows(wrapper)).toEqual([]);
    });
  });
});
