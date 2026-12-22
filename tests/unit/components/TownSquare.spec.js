import { afterEach, describe, expect, it, vi } from "vitest";
import { mountComponent } from "../helpers/mount";
import TownSquare from "../../../src/components/TownSquare.vue";

// TownSquare talks to each seat through Player's "trigger" event, which the tests emit from a stub.
const PlayerStub = {
  name: "Player",
  props: ["player"],
  template: `<li class="player-stub">{{ player.name }}</li>`,
};

const mountTownSquare = ({
  names = ["Alice", "Bob", "Carol", "Dave"],
  spectator = false,
  setup = () => {},
} = {}) =>
  mountComponent(TownSquare, {
    stubs: {
      Player: PlayerStub,
    },
    setupStore: (store) => {
      names.forEach((name) => store.commit("players/add", name));
      store.commit("session/setSpectator", spectator);
      setup(store);
    },
  });

const seat = (wrapper, index) =>
  wrapper.findAllComponents(PlayerStub).at(index);

const trigger = async (wrapper, index, method, param) => {
  const params = param === undefined ? [method] : [method, param];
  seat(wrapper, index).vm.$emit("trigger", params);
  await wrapper.vm.$nextTick();
};

const playerAt = (store, index) => store.state.players.players[index];

afterEach(() => {
  vi.restoreAllMocks();
});

describe("TownSquare", () => {
  describe("seats", () => {
    it("renders a seat for each player, in order", () => {
      const { wrapper } = mountTownSquare();
      expect(
        wrapper.findAllComponents(PlayerStub).wrappers.map((w) => w.text()),
      ).toEqual(["Alice", "Bob", "Carol", "Dave"]);
      expect(wrapper.find(".circle").classes()).toContain("size-4");
    });

    it("marks the town square as public, spectating or voting", () => {
      const { wrapper } = mountTownSquare({
        spectator: true,
        setup: (store) =>
          store.commit("session/nomination", { nomination: [0, 1] }),
      });
      expect(wrapper.classes()).toEqual(
        expect.arrayContaining(["public", "spectator", "vote"]),
      );
    });

    it("ignores triggers it does not know", async () => {
      const { wrapper, mutations } = mountTownSquare();
      await trigger(wrapper, 0, "notAMethod");
      expect(mutations).toEqual([]);
    });
  });

  describe("demon bluffs", () => {
    it("are hidden when there are no players", () => {
      const { wrapper } = mountTownSquare({ names: [] });
      expect(wrapper.find(".bluffs").exists()).toBe(false);
    });

    it("show three bluff slots with the chosen roles", () => {
      const { wrapper } = mountTownSquare({
        setup: (store) =>
          store.commit("players/setBluff", {
            index: 1,
            role: { id: "chef", name: "Chef" },
          }),
      });
      const tokens = wrapper.findAll(".bluffs .token");
      expect(tokens).toHaveLength(3);
      expect(tokens.at(1).find("textPath").text()).toBe("Chef");
      expect(wrapper.find(".bluffs h3").text()).toBe("Demon bluffs");
    });

    it("are titled other characters for spectators", () => {
      const { wrapper } = mountTownSquare({ spectator: true });
      expect(wrapper.find(".bluffs h3").text()).toBe("Other characters");
    });

    it("open the role modal for the clicked bluff slot", async () => {
      const { wrapper, mutations, store } = mountTownSquare();
      await wrapper.findAll(".bluffs li").at(1).trigger("click");
      expect(mutations).toEqual([{ type: "toggleModal", payload: "role" }]);
      expect(wrapper.find(".modal h3").text()).toBe(
        "Choose a new character for bluffing",
      );
      await wrapper.find(".modal .tokens li.townsfolk").trigger("click");
      expect(store.state.players.bluffs[1].team).toBe("townsfolk");
      expect(store.state.players.bluffs[0]).toEqual({});
    });

    it("can be closed and opened again", async () => {
      const { wrapper } = mountTownSquare();
      const [close, open] = wrapper.findAll(".bluffs h3 .icon-stub").wrappers;
      await close.trigger("click");
      expect(wrapper.find(".bluffs").classes()).toContain("closed");
      await open.trigger("click");
      expect(wrapper.find(".bluffs").classes()).not.toContain("closed");
    });
  });

  describe("fabled", () => {
    const addFabled =
      (...ids) =>
      (store) =>
        ids.forEach((id) =>
          store.commit("players/setFabled", {
            fabled: store.state.fabled.get(id),
          }),
        );

    it("are hidden when none are in play", () => {
      const { wrapper } = mountTownSquare();
      expect(wrapper.find(".fabled").exists()).toBe(false);
    });

    it("show each fabled in play", () => {
      const { wrapper } = mountTownSquare({
        setup: addFabled("angel", "doomsayer"),
      });
      expect(
        wrapper
          .findAll(".fabled .token textPath")
          .wrappers.map((w) => w.text()),
      ).toEqual(["Angel", "Doomsayer"]);
    });

    it("show their place in the night order with its reminder", () => {
      const { wrapper } = mountTownSquare({
        setup: addFabled("stormcatcher", "toymaker"),
      });
      const [stormCatcher, toymaker] = wrapper.findAll(".fabled li").wrappers;
      const first = stormCatcher.find(".night-order.first");
      expect(first.find("em").text()).toBe("1.");
      expect(first.find("span").text()).toMatch(/^Mark a good player as/);
      expect(stormCatcher.find(".night-order.other").exists()).toBe(false);
      const other = toymaker.find(".night-order.other");
      expect(other.find("em").text()).toBe("1.");
      expect(other.find("span").text()).toMatch(
        /^If it is a night when a Demon attack could end the game/,
      );
    });

    it("hide the night order when it is turned off", () => {
      const { wrapper } = mountTownSquare({
        setup: (store) => {
          addFabled("stormcatcher")(store);
          store.commit("toggleNightOrder", false);
        },
      });
      expect(wrapper.find(".fabled .night-order").exists()).toBe(false);
    });

    it("are removed when the storyteller clicks one", async () => {
      const { wrapper, mutations } = mountTownSquare({
        setup: addFabled("angel", "doomsayer"),
      });
      await wrapper.findAll(".fabled li").at(1).trigger("click");
      expect(mutations).toEqual([
        { type: "players/setFabled", payload: { index: 1 } },
      ]);
    });

    it("can't be removed by spectators", async () => {
      const { wrapper, mutations } = mountTownSquare({
        spectator: true,
        setup: addFabled("angel"),
      });
      await wrapper.find(".fabled li").trigger("click");
      expect(mutations).toEqual([]);
    });

    it("can be closed and opened again", async () => {
      const { wrapper } = mountTownSquare({ setup: addFabled("angel") });
      const [close, open] = wrapper.findAll(".fabled h3 .icon-stub").wrappers;
      await close.trigger("click");
      expect(wrapper.find(".fabled").classes()).toContain("closed");
      await open.trigger("click");
      expect(wrapper.find(".fabled").classes()).not.toContain("closed");
    });
  });

  describe("modals", () => {
    it("open the role modal for a seat", async () => {
      const { wrapper, mutations, store } = mountTownSquare();
      await trigger(wrapper, 2, "openRoleModal");
      expect(mutations).toEqual([{ type: "toggleModal", payload: "role" }]);
      expect(wrapper.find(".modal h3").text()).toBe(
        "Choose a new character for Carol",
      );
      await wrapper.find(".modal .tokens li.townsfolk").trigger("click");
      expect(playerAt(store, 2).role.team).toBe("townsfolk");
    });

    it("don't let spectators change a traveler's role", async () => {
      const { wrapper, mutations } = mountTownSquare({
        spectator: true,
        setup: (store) =>
          store.commit("players/update", {
            player: playerAt(store, 2),
            property: "role",
            value: { id: "beggar", team: "traveler" },
          }),
      });
      await trigger(wrapper, 2, "openRoleModal");
      expect(mutations).toEqual([]);
    });

    it("open the reminder modal for a seat", async () => {
      const { wrapper, mutations, store } = mountTownSquare();
      await trigger(wrapper, 3, "openReminderModal");
      expect(mutations).toEqual([{ type: "toggleModal", payload: "reminder" }]);
      const reminder = wrapper.find(".modal .reminder");
      const name = reminder.find(".text").text();
      await reminder.trigger("click");
      expect(playerAt(store, 3).reminders.map((r) => r.name)).toEqual([name]);
    });
  });

  describe("claiming a seat", () => {
    const asSpectator = (claimedIndex) => ({
      spectator: true,
      setup: (store) => {
        store.commit("session/setPlayerId", "me");
        if (claimedIndex !== undefined) {
          store.commit("players/update", {
            player: playerAt(store, claimedIndex),
            property: "id",
            value: "me",
          });
        }
      },
    });

    it("claims the seat for a spectator", async () => {
      const { wrapper, mutations } = mountTownSquare(asSpectator());
      await trigger(wrapper, 1, "claimSeat");
      expect(mutations).toEqual([{ type: "session/claimSeat", payload: 1 }]);
    });

    it("vacates the seat when the spectator already sits there", async () => {
      const { wrapper, mutations } = mountTownSquare(asSpectator(1));
      await trigger(wrapper, 1, "claimSeat");
      expect(mutations).toEqual([{ type: "session/claimSeat", payload: -1 }]);
    });

    it("does nothing for the storyteller", async () => {
      const { wrapper, mutations } = mountTownSquare();
      await trigger(wrapper, 1, "claimSeat");
      expect(mutations).toEqual([]);
    });
  });

  describe("removing a player", () => {
    const confirmWith = (answer) =>
      vi.spyOn(window, "confirm").mockReturnValue(answer);

    it("removes the player after the storyteller confirms", async () => {
      const confirm = confirmWith(true);
      const { wrapper, mutations } = mountTownSquare();
      await trigger(wrapper, 1, "removePlayer");
      expect(confirm).toHaveBeenCalledWith("Do you really want to remove Bob?");
      expect(mutations).toEqual([{ type: "players/remove", payload: 1 }]);
    });

    it("keeps the player when the storyteller cancels", async () => {
      confirmWith(false);
      const { wrapper, mutations } = mountTownSquare();
      await trigger(wrapper, 1, "removePlayer");
      expect(mutations).toEqual([]);
    });

    it("does nothing for spectators", async () => {
      const confirm = confirmWith(true);
      const { wrapper, mutations } = mountTownSquare({ spectator: true });
      await trigger(wrapper, 1, "removePlayer");
      expect(confirm).not.toHaveBeenCalled();
      expect(mutations).toEqual([]);
    });

    it("does nothing while a vote is locked", async () => {
      confirmWith(true);
      const { wrapper, mutations } = mountTownSquare({
        setup: (store) =>
          store.commit("session/nomination", {
            nomination: [0, 1],
            lockedVote: 2,
          }),
      });
      await trigger(wrapper, 3, "removePlayer");
      expect(mutations).toEqual([]);
    });

    it("cancels the nomination when the nominator or nominee is removed", async () => {
      confirmWith(true);
      const { wrapper, mutations } = mountTownSquare({
        setup: (store) =>
          store.commit("session/nomination", { nomination: [0, 2] }),
      });
      await trigger(wrapper, 2, "removePlayer");
      expect(mutations).toEqual([
        { type: "session/nomination", payload: undefined },
        { type: "players/remove", payload: 2 },
      ]);
    });

    it("shifts the nomination when an earlier seat is removed", async () => {
      confirmWith(true);
      const { wrapper, mutations } = mountTownSquare({
        setup: (store) =>
          store.commit("session/nomination", { nomination: [1, 3] }),
      });
      await trigger(wrapper, 0, "removePlayer");
      expect(mutations).toEqual([
        { type: "session/setNomination", payload: [0, 2] },
        { type: "players/remove", payload: 0 },
      ]);
    });
  });

  describe("swapping players", () => {
    it("highlights the seat being swapped from", async () => {
      const { wrapper } = mountTownSquare();
      await trigger(wrapper, 0, "swapPlayer");
      expect(seat(wrapper, 0).classes()).toEqual(
        expect.arrayContaining(["from", "swap"]),
      );
      expect(seat(wrapper, 2).classes()).toContain("swap");
      expect(seat(wrapper, 2).classes()).not.toContain("from");
    });

    it("swaps the two chosen seats", async () => {
      const { wrapper, store, mutations } = mountTownSquare();
      await trigger(wrapper, 0, "swapPlayer");
      await trigger(wrapper, 2, "swapPlayer", playerAt(store, 2));
      expect(mutations).toEqual([{ type: "players/swap", payload: [0, 2] }]);
      expect(seat(wrapper, 0).classes()).not.toContain("swap");
    });

    it("updates the nomination when a nominated player is swapped", async () => {
      const { wrapper, store, mutations } = mountTownSquare({
        setup: (store) =>
          store.commit("session/nomination", { nomination: [0, 1] }),
      });
      await trigger(wrapper, 0, "swapPlayer");
      await trigger(wrapper, 3, "swapPlayer", playerAt(store, 3));
      expect(mutations).toEqual([
        { type: "session/setNomination", payload: [3, 1] },
        { type: "players/swap", payload: [0, 3] },
      ]);
    });

    it("updates the nomination when a player swaps onto a nominated seat", async () => {
      const { wrapper, store, mutations } = mountTownSquare({
        setup: (store) =>
          store.commit("session/nomination", { nomination: [0, 1] }),
      });
      await trigger(wrapper, 2, "swapPlayer");
      await trigger(wrapper, 1, "swapPlayer", playerAt(store, 1));
      expect(mutations).toEqual([
        { type: "session/setNomination", payload: [0, 2] },
        { type: "players/swap", payload: [2, 1] },
      ]);
    });

    it("does nothing for spectators", async () => {
      const { wrapper, store, mutations } = mountTownSquare({
        spectator: true,
      });
      await trigger(wrapper, 0, "swapPlayer");
      await trigger(wrapper, 2, "swapPlayer", playerAt(store, 2));
      expect(seat(wrapper, 0).classes()).not.toContain("swap");
      expect(mutations).toEqual([]);
    });
  });

  describe("moving players", () => {
    it("moves the chosen player to the chosen seat", async () => {
      const { wrapper, store, mutations } = mountTownSquare();
      await trigger(wrapper, 0, "movePlayer");
      expect(seat(wrapper, 0).classes()).toEqual(
        expect.arrayContaining(["from", "move"]),
      );
      await trigger(wrapper, 2, "movePlayer", playerAt(store, 2));
      expect(mutations).toEqual([{ type: "players/move", payload: [0, 2] }]);
      expect(seat(wrapper, 0).classes()).not.toContain("move");
    });

    it("updates the nomination for the seats that shift", async () => {
      const { wrapper, store, mutations } = mountTownSquare({
        setup: (store) =>
          store.commit("session/nomination", { nomination: [0, 2] }),
      });
      await trigger(wrapper, 0, "movePlayer");
      await trigger(wrapper, 3, "movePlayer", playerAt(store, 3));
      expect(mutations).toEqual([
        { type: "session/setNomination", payload: [3, 1] },
        { type: "players/move", payload: [0, 3] },
      ]);
    });

    it("updates the nomination when a player moves to an earlier seat", async () => {
      const { wrapper, store, mutations } = mountTownSquare({
        setup: (store) =>
          store.commit("session/nomination", { nomination: [0, 1] }),
      });
      await trigger(wrapper, 3, "movePlayer");
      await trigger(wrapper, 1, "movePlayer", playerAt(store, 1));
      expect(mutations).toEqual([
        { type: "session/setNomination", payload: [0, 2] },
        { type: "players/move", payload: [3, 1] },
      ]);
    });

    it("does nothing while a vote is locked", async () => {
      const { wrapper, store, mutations } = mountTownSquare({
        setup: (store) =>
          store.commit("session/nomination", {
            nomination: [0, 1],
            lockedVote: 2,
          }),
      });
      await trigger(wrapper, 2, "movePlayer");
      await trigger(wrapper, 3, "movePlayer", playerAt(store, 3));
      expect(mutations).toEqual([]);
    });
  });

  describe("nominating", () => {
    it("nominates the chosen player", async () => {
      const { wrapper, store, mutations } = mountTownSquare();
      await trigger(wrapper, 1, "nominatePlayer");
      expect(seat(wrapper, 1).classes()).toEqual(
        expect.arrayContaining(["from", "nominate"]),
      );
      await trigger(wrapper, 3, "nominatePlayer", playerAt(store, 3));
      expect(mutations).toEqual([
        { type: "session/nomination", payload: { nomination: [1, 3] } },
      ]);
      expect(seat(wrapper, 1).classes()).not.toContain("nominate");
    });

    it("cancels a pending nomination from the prompt without starting a vote", async () => {
      const { wrapper, mutations } = mountTownSquare();
      expect(wrapper.find(".nomination-prompt").exists()).toBe(false);
      await trigger(wrapper, 1, "nominatePlayer");
      const prompt = wrapper.find(".nomination-prompt");
      expect(prompt.text()).toContain("Bob");
      expect(prompt.find("button").text()).toBe("Cancel");

      await prompt.find("button").trigger("click");
      expect(wrapper.find(".nomination-prompt").exists()).toBe(false);
      expect(seat(wrapper, 1).classes()).not.toContain("nominate");
      expect(mutations).toEqual([]);
    });

    it("cancels when the storyteller chooses Nomination on the same seat again", async () => {
      const { wrapper, mutations } = mountTownSquare();
      await trigger(wrapper, 1, "nominatePlayer");
      await trigger(wrapper, 1, "nominatePlayer");
      expect(seat(wrapper, 1).classes()).not.toContain("nominate");
      expect(wrapper.find(".nomination-prompt").exists()).toBe(false);
      expect(mutations).toEqual([]);
    });

    it("does nothing for spectators", async () => {
      const { wrapper, mutations } = mountTownSquare({ spectator: true });
      await trigger(wrapper, 1, "nominatePlayer");
      expect(seat(wrapper, 1).classes()).not.toContain("nominate");
      expect(wrapper.find(".nomination-prompt").exists()).toBe(false);
      expect(mutations).toEqual([]);
    });
  });

  it("cancels a swap, move or nomination in progress", async () => {
    const { wrapper } = mountTownSquare();
    await trigger(wrapper, 0, "swapPlayer");
    await trigger(wrapper, 0, "cancel");
    expect(seat(wrapper, 0).classes()).not.toContain("from");
    expect(seat(wrapper, 0).classes()).not.toContain("swap");
  });
});
