import { afterEach, describe, expect, it, vi } from "vitest";
import { mountComponent } from "../helpers/mount";
import Player from "../../../src/components/Player.vue";

// Token has its own spec and needs a filter that main.js registers globally.
const TokenStub = { props: ["role"], template: "<div class='token-stub' />" };

const mountPlayer = ({
  index = 0,
  names = ["Alice", "Bob", "Carol", "Dave"],
  spectator = false,
  setup = () => {},
} = {}) => {
  let player;
  const mounted = mountComponent(Player, {
    stubs: { Token: TokenStub },
    setupStore: (store) => {
      names.forEach((name) => store.commit("players/add", name));
      store.commit("session/setSpectator", spectator);
      player = store.state.players.players[index];
      setup(store, player);
    },
    // a getter, because the player only exists once setupStore has run
    propsData: {
      get player() {
        return player;
      },
    },
  });
  return { ...mounted, player };
};

// committing session/setSessionId would make the live session try to connect
const inLiveSession = (store) => {
  store.state.session.sessionId = "game";
};

const update = (player, property, value) => (store) =>
  store.commit("players/update", { player, property, value });

const updated = (player, property, value) => ({
  type: "players/update",
  payload: { player, property, value },
});

const icon = (wrapper, selector) => wrapper.find(`.icon-stub${selector}`);

const openMenu = async (wrapper) => {
  await wrapper.find(".name").trigger("click");
  return wrapper
    .findAll(".menu > li")
    .wrappers.map((item) => item.text().replace(/\s+/g, " "));
};

const clickMenuItem = async (wrapper, label) => {
  await wrapper.find(".name").trigger("click");
  const item = wrapper
    .findAll(".menu > li")
    .wrappers.find((li) => li.text().includes(label));
  await item.trigger("click");
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe("Player", () => {
  describe("rendering", () => {
    it("shows the player's name and pronouns", () => {
      const { wrapper } = mountPlayer({
        setup: (store, player) => update(player, "pronouns", "she/her")(store),
      });
      expect(wrapper.find(".name > span").text()).toBe("Alice");
      expect(wrapper.find(".pronouns").text()).toBe("she/her");
    });

    it("hides pronouns that aren't set", () => {
      const { wrapper } = mountPlayer();
      expect(wrapper.find(".pronouns").exists()).toBe(false);
    });

    it("shows the player's state and team", () => {
      const { wrapper } = mountPlayer({
        index: 1,
        setup: (store, player) => {
          update(player, "isDead", true)(store);
          update(player, "isVoteless", true)(store);
          update(player, "role", store.state.roles.get("poisoner"))(store);
          store.commit("session/setMarkedPlayer", 1);
          store.commit("session/nomination", { nomination: [0, 2] });
          store.commit("session/voteSync", [1, true]);
        },
      });
      expect(wrapper.find(".player").classes()).toEqual(
        expect.arrayContaining([
          "dead",
          "no-vote",
          "marked",
          "vote-yes",
          "minion",
        ]),
      );
    });

    it("marks the seat the viewer claimed in a live session", () => {
      const { wrapper } = mountPlayer({
        setup: (store, player) => {
          store.commit("session/setPlayerId", "me");
          inLiveSession(store);
          update(player, "id", "me")(store);
        },
      });
      expect(wrapper.find(".player").classes()).toContain("you");
    });

    it.each([
      [6, "18vh"],
      [10, "16vh"],
      [15, "14vh"],
      [16, "12vh"],
    ])("sizes seats for %i players at %s", (count, width) => {
      const { wrapper } = mountPlayer({
        names: Array.from({ length: count }, (_, i) => `Player ${i}`),
      });
      expect(wrapper.attributes("style")).toBe(`width: ${width};`);
    });

    it("shows the role's place in the night order with its reminder", () => {
      const { wrapper } = mountPlayer({
        setup: (store, player) =>
          update(player, "role", store.state.roles.get("poisoner"))(store),
      });
      const first = wrapper.find(".night-order.first");
      expect(first.find("em").text()).toBe("1.");
      expect(first.find("span").text()).toBe(
        "The Poisoner points to a player. That player is poisoned.",
      );
      expect(wrapper.find(".night-order.other em").text()).toBe("1.");
    });

    it("hides the night order when it is turned off", () => {
      const { wrapper } = mountPlayer({
        setup: (store, player) => {
          update(player, "role", store.state.roles.get("poisoner"))(store);
          store.commit("toggleNightOrder", false);
        },
      });
      expect(wrapper.find(".night-order").exists()).toBe(false);
    });

    it("shows a seat icon for a claimed seat, highlighted once roles are sent", () => {
      const { wrapper } = mountPlayer({
        setup: (store, player) => {
          inLiveSession(store);
          update(player, "id", "someone")(store);
          store.commit("session/distributeRoles", true);
        },
      });
      expect(icon(wrapper, ".seat").classes()).toContain("highlight");
    });

    it("hides the seat icon outside a live session", () => {
      const { wrapper } = mountPlayer({
        setup: (store, player) => update(player, "id", "someone")(store),
      });
      expect(icon(wrapper, ".seat").exists()).toBe(false);
    });
  });

  describe("reminders", () => {
    const withReminders = (store, player) =>
      update(player, "reminders", [
        { role: "washerwoman", name: "Townsfolk" },
        { role: "poisoner", name: "Poisoned" },
      ])(store);

    it("shows each reminder with its role's icon", () => {
      const { wrapper } = mountPlayer({ setup: withReminders });
      const reminders = wrapper.findAll(".reminder:not(.add)").wrappers;
      expect(reminders.map((r) => r.find(".text").text())).toEqual([
        "Townsfolk",
        "Poisoned",
      ]);
      expect(reminders[0].find(".icon").attributes("style")).toContain(
        "icons/washerwoman.png",
      );
    });

    it("shows a reminder's own image when custom images are allowed", () => {
      const { wrapper } = mountPlayer({
        setup: (store, player) => {
          update(player, "reminders", [
            {
              role: "custom",
              name: "Mark",
              image: "https://example.com/m.png",
            },
          ])(store);
          store.commit("toggleImageOptIn", true);
        },
      });
      expect(wrapper.find(".reminder .icon").attributes("style")).toContain(
        "https://example.com/m.png",
      );
    });

    it("removes a reminder when it is clicked", async () => {
      const { wrapper, player, mutations } = mountPlayer({
        setup: withReminders,
      });
      const [, poisoned] = player.reminders;
      await wrapper.find(".reminder").trigger("click");
      expect(mutations).toEqual([updated(player, "reminders", [poisoned])]);
    });

    it("asks to open the reminder modal from the add button", async () => {
      const { wrapper } = mountPlayer();
      await wrapper.find(".reminder.add").trigger("click");
      expect(wrapper.emitted("trigger")).toEqual([[["openReminderModal"]]]);
    });
  });

  it("asks to open the role modal when its token is clicked", async () => {
    const { wrapper } = mountPlayer();
    wrapper.findComponent(TokenStub).vm.$emit("set-role");
    expect(wrapper.emitted("trigger")).toEqual([[["openRoleModal"]]]);
  });

  describe("life and death in the town square", () => {
    it("kills a living player", async () => {
      const { wrapper, player, mutations } = mountPlayer();
      await wrapper.find(".shroud").trigger("click");
      expect(mutations).toEqual([updated(player, "isDead", true)]);
    });

    it("clears a mark on a player who dies", async () => {
      const { wrapper, player, mutations } = mountPlayer({
        setup: (store, player) => update(player, "isMarked", true)(store),
      });
      await wrapper.find(".life").trigger("click");
      expect(mutations).toEqual([
        updated(player, "isDead", true),
        updated(player, "isMarked", false),
      ]);
    });

    it("uses up a dead player's ghost vote", async () => {
      const { wrapper, player, mutations } = mountPlayer({
        setup: (store, player) => update(player, "isDead", true)(store),
      });
      await wrapper.find(".shroud").trigger("click");
      expect(mutations).toEqual([updated(player, "isVoteless", true)]);
    });

    it("revives a dead player without a ghost vote", async () => {
      const { wrapper, player, mutations } = mountPlayer({
        setup: (store, player) => {
          update(player, "isDead", true)(store);
          update(player, "isVoteless", true)(store);
        },
      });
      await wrapper.find(".shroud").trigger("click");
      expect(mutations).toEqual([
        updated(player, "isVoteless", false),
        updated(player, "isDead", false),
      ]);
    });

    it("uses up the ghost vote from its icon", async () => {
      const { wrapper, player, mutations } = mountPlayer({
        setup: (store, player) => update(player, "isDead", true)(store),
      });
      await icon(wrapper, ".has-vote").trigger("click");
      expect(mutations).toEqual([updated(player, "isVoteless", true)]);
    });

    it("can't be changed by spectators", async () => {
      const { wrapper, mutations } = mountPlayer({ spectator: true });
      await wrapper.find(".shroud").trigger("click");
      expect(mutations).toEqual([]);
    });
  });

  describe("life and death in the grimoire", () => {
    const inGrimoire = (more) => (store, player) => {
      store.commit("toggleGrimoire", false);
      more(store, player);
    };

    it("kills a living player and clears their mark", async () => {
      const { wrapper, player, mutations } = mountPlayer({
        setup: inGrimoire((store, player) =>
          update(player, "isMarked", true)(store),
        ),
      });
      await wrapper.find(".shroud").trigger("click");
      expect(mutations).toEqual([
        updated(player, "isDead", true),
        updated(player, "isMarked", false),
      ]);
    });

    it("revives a dead player and gives back their ghost vote", async () => {
      const { wrapper, player, mutations } = mountPlayer({
        setup: inGrimoire((store, player) => {
          update(player, "isDead", true)(store);
          update(player, "isVoteless", true)(store);
        }),
      });
      await wrapper.find(".shroud").trigger("click");
      expect(mutations).toEqual([
        updated(player, "isDead", false),
        updated(player, "isVoteless", false),
      ]);
    });
  });

  describe("storyteller menu", () => {
    it("offers the storyteller's actions", async () => {
      const { wrapper } = mountPlayer();
      expect(await openMenu(wrapper)).toEqual([
        "Change Pronouns",
        "Rename",
        "Move player",
        "Swap seats",
        "Remove",
        "Nomination",
      ]);
    });

    it("offers to empty a claimed seat in a live session", async () => {
      const { wrapper } = mountPlayer({
        setup: (store, player) => {
          inLiveSession(store);
          update(player, "id", "someone")(store);
        },
      });
      expect(await openMenu(wrapper)).toContain("Empty seat");
    });

    it("hides Nomination while a nomination is running", async () => {
      const { wrapper } = mountPlayer({
        setup: (store) =>
          store.commit("session/nomination", { nomination: [1, 2] }),
      });
      expect(await openMenu(wrapper)).not.toContain("Nomination");
    });

    it("closes again when the name is clicked a second time", async () => {
      const { wrapper } = mountPlayer();
      await openMenu(wrapper);
      await wrapper.find(".name").trigger("click");
      expect(wrapper.find(".menu").exists()).toBe(false);
    });

    it("renames the player", async () => {
      vi.spyOn(window, "prompt").mockReturnValue("Alicia");
      const { wrapper, player, mutations } = mountPlayer();
      await clickMenuItem(wrapper, "Rename");
      expect(window.prompt).toHaveBeenCalledWith("Player name", "Alice");
      expect(mutations).toEqual([updated(player, "name", "Alicia")]);
      expect(wrapper.find(".menu").exists()).toBe(false);
    });

    it("keeps the name when renaming is cancelled", async () => {
      vi.spyOn(window, "prompt").mockReturnValue(null);
      const { wrapper, player, mutations } = mountPlayer();
      await clickMenuItem(wrapper, "Rename");
      expect(mutations).toEqual([updated(player, "name", "Alice")]);
    });

    it("changes the player's pronouns", async () => {
      vi.spyOn(window, "prompt").mockReturnValue("they/them");
      const { wrapper, player, mutations } = mountPlayer();
      await clickMenuItem(wrapper, "Change Pronouns");
      expect(mutations).toEqual([updated(player, "pronouns", "they/them")]);
    });

    it("keeps the pronouns when changing them is cancelled", async () => {
      vi.spyOn(window, "prompt").mockReturnValue(null);
      const { wrapper, mutations } = mountPlayer();
      await clickMenuItem(wrapper, "Change Pronouns");
      expect(mutations).toEqual([]);
    });

    it("empties a claimed seat", async () => {
      const { wrapper, player, mutations } = mountPlayer({
        setup: (store, player) => {
          inLiveSession(store);
          update(player, "id", "someone")(store);
        },
      });
      await clickMenuItem(wrapper, "Empty seat");
      expect(mutations).toContainEqual(updated(player, "id", ""));
    });

    it.each([
      ["Move player", ["movePlayer", undefined]],
      ["Swap seats", ["swapPlayer", undefined]],
      ["Remove", ["removePlayer"]],
      ["Nomination", ["nominatePlayer", undefined]],
    ])("asks the town square to start '%s'", async (label, trigger) => {
      const { wrapper } = mountPlayer();
      await clickMenuItem(wrapper, label);
      expect(wrapper.emitted("trigger")).toEqual([[trigger]]);
      expect(wrapper.find(".menu").exists()).toBe(false);
    });
  });

  describe("spectator menu", () => {
    const asSpectator = (seatId) => ({
      spectator: true,
      setup: (store, player) => {
        store.commit("session/setPlayerId", "me");
        if (seatId) update(player, "id", seatId)(store);
      },
    });

    it("offers to claim an empty seat", async () => {
      const { wrapper } = mountPlayer(asSpectator());
      expect(await openMenu(wrapper)).toEqual(["Claim seat"]);
    });

    it("offers to vacate and change pronouns on the spectator's own seat", async () => {
      const { wrapper } = mountPlayer(asSpectator("me"));
      expect(await openMenu(wrapper)).toEqual([
        "Change Pronouns",
        "Vacate seat",
      ]);
    });

    it("shows a seat someone else claimed as occupied", async () => {
      const { wrapper } = mountPlayer(asSpectator("someone"));
      await openMenu(wrapper);
      const item = wrapper.find(".menu > li");
      expect(item.text()).toBe("Seat occupied");
      expect(item.classes()).toContain("disabled");
    });

    it("asks the town square to claim the seat", async () => {
      const { wrapper } = mountPlayer(asSpectator());
      await clickMenuItem(wrapper, "Claim seat");
      expect(wrapper.emitted("trigger")).toEqual([[["claimSeat"]]]);
    });

    it("lets spectators change the pronouns on their own seat", async () => {
      vi.spyOn(window, "prompt").mockReturnValue("he/him");
      const { wrapper, player, mutations } = mountPlayer(asSpectator("me"));
      await clickMenuItem(wrapper, "Change Pronouns");
      expect(mutations).toEqual([updated(player, "pronouns", "he/him")]);
    });
  });

  describe("overlay buttons", () => {
    it.each([
      [".cancel", ["cancel"]],
      [".swap", ["swapPlayer"]],
      [".move", ["movePlayer"]],
      [".nominate", ["nominatePlayer"]],
    ])(
      "%s asks the town square to act on this player",
      async (selector, [method]) => {
        const { wrapper, player } = mountPlayer();
        await icon(wrapper, selector).trigger("click");
        const expected = method === "cancel" ? [method] : [method, player];
        expect(wrapper.emitted("trigger")).toEqual([[expected]]);
      },
    );
  });

  describe("overriding a locked vote", () => {
    // with 4 players and Bob (seat 1) nominated, voting starts at Carol (seat 2)
    const lockedPast = (lockedVote) => (store) =>
      store.commit("session/nomination", { nomination: [0, 1], lockedVote });

    it("flips the vote of a player the vote has already passed", async () => {
      const { wrapper, mutations } = mountPlayer({
        index: 2,
        setup: lockedPast(2),
      });
      expect(wrapper.find(".player").classes()).toContain("vote-lock");
      await icon(wrapper, ".vote[title='Hand UP']").trigger("click");
      expect(mutations).toEqual([
        { type: "session/voteSync", payload: [2, true] },
      ]);
    });

    it("does nothing for a player the vote hasn't reached", async () => {
      const { wrapper, mutations } = mountPlayer({
        index: 3,
        setup: lockedPast(2),
      });
      expect(wrapper.find(".player").classes()).not.toContain("vote-lock");
      await icon(wrapper, ".vote[title='Hand UP']").trigger("click");
      expect(mutations).toEqual([]);
    });

    it("does nothing for spectators", async () => {
      const { wrapper, mutations } = mountPlayer({
        index: 2,
        spectator: true,
        setup: lockedPast(2),
      });
      await icon(wrapper, ".vote[title='Hand UP']").trigger("click");
      expect(mutations).toEqual([]);
    });
  });
});
