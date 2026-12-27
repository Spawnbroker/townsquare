import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mountComponent } from "../helpers/mount";
import Menu from "../../../src/components/Menu.vue";
import { hostKeyFor } from "../../../src/store/identity";

const NAMES = ["Alice", "Bob", "Carol", "Dave", "Eve"];

const mountMenu = ({ names = [], spectator = false, setup = () => {} } = {}) =>
  mountComponent(Menu, {
    setupStore: (store) => {
      names.forEach((name) => store.commit("players/add", name));
      store.commit("session/setSpectator", spectator);
      setup(store);
    },
  });

const inLiveSession = (store) => store.commit("session/setSessionId", "game");

const withVoteHistory = (count) => (store) => {
  const { players } = store.state.players;
  for (let i = 0; i < count; i++) {
    store.commit("session/nomination", {
      nomination: [0, 1],
      lockedVote: players.length + 1,
    });
    store.commit("session/addHistory", players);
  }
  store.commit("session/nomination");
};

const icon = (wrapper, name) => wrapper.find(`.icon-stub[data-icon="${name}"]`);

const TAB_ICONS = {
  grimoire: "book-open",
  session: "tower-broadcast",
  players: "users",
  characters: "masks-theater",
  help: "question",
};

const openTab = async (wrapper, tab) => {
  await wrapper.find(`.tabs [data-icon="${TAB_ICONS[tab]}"]`).trigger("click");
};

const menuItems = (wrapper) =>
  wrapper
    .findAll(".menu li:not(.tabs):not(.headline)")
    .map((item) => item.text().replace(/\s+/g, " "));

const headline = (wrapper) => wrapper.find(".menu .headline").text();

const clickItem = async (wrapper, label) => {
  const item = wrapper
    .findAll(".menu li:not(.tabs):not(.headline)")
    .find((li) => li.text().replace(/\s+/g, " ").startsWith(label));
  await item.trigger("click");
};

// mutations bound straight to a click get the click event as their payload, which they ignore
const types = (mutations) => mutations.map(({ type }) => type);

const answerPrompt = (answer) =>
  vi.spyOn(window, "prompt").mockReturnValue(answer);
const answerConfirm = (answer) =>
  vi.spyOn(window, "confirm").mockReturnValue(answer);

let writeText;

beforeEach(() => {
  writeText = vi.fn();
  Object.defineProperty(navigator, "clipboard", {
    value: { writeText },
    configurable: true,
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("Menu", () => {
  describe("vote history indicator", () => {
    it("shows the number of recorded nominations in a live session", () => {
      const { wrapper } = mountMenu({
        names: NAMES,
        setup: (store) => {
          inLiveSession(store);
          withVoteHistory(2)(store);
        },
      });
      const summary = wrapper.find(".nomlog-summary");
      expect(summary.isVisible()).toBe(true);
      expect(summary.text()).toBe("2");
      expect(summary.attributes("title")).toBe("2 recent nominations");
    });

    it("uses the singular for one nomination", () => {
      const { wrapper } = mountMenu({
        names: NAMES,
        setup: (store) => {
          inLiveSession(store);
          withVoteHistory(1)(store);
        },
      });
      expect(wrapper.find(".nomlog-summary").attributes("title")).toBe(
        "1 recent nomination",
      );
    });

    it("is hidden without vote history", () => {
      const { wrapper } = mountMenu({ setup: inLiveSession });
      expect(wrapper.find(".nomlog-summary").isVisible()).toBe(false);
    });

    it("opens the vote history", async () => {
      const { wrapper, mutations } = mountMenu({
        names: NAMES,
        setup: (store) => {
          inLiveSession(store);
          withVoteHistory(1)(store);
        },
      });
      await wrapper.find(".nomlog-summary").trigger("click");
      expect(mutations).toEqual([
        { type: "toggleModal", payload: "voteHistory" },
      ]);
    });
  });

  describe("session indicator", () => {
    it("is hidden outside a live session", () => {
      const { wrapper } = mountMenu();
      expect(wrapper.find(".session").exists()).toBe(false);
    });

    it("shows the number of other players and the latency", () => {
      const { wrapper } = mountMenu({
        spectator: true,
        setup: (store) => {
          inLiveSession(store);
          store.commit("session/setPlayerCount", 3);
          store.commit("session/setPing", 42);
          store.commit("session/setReconnecting", true);
        },
      });
      const session = wrapper.find(".session");
      expect(session.text()).toBe("3");
      expect(session.attributes("title")).toBe(
        "3 other players in this session (42ms latency)",
      );
      expect(session.classes()).toEqual(
        expect.arrayContaining(["spectator", "reconnecting"]),
      );
    });

    it("leaves the session after confirming", async () => {
      answerConfirm(true);
      const { wrapper, mutations } = mountMenu({ setup: inLiveSession });
      await wrapper.find(".session").trigger("click");
      expect(window.confirm).toHaveBeenCalledWith(
        "Are you sure you want to leave the active live game?",
      );
      expect(mutations).toEqual([
        { type: "session/setSpectator", payload: false },
        { type: "session/setSessionId", payload: "" },
      ]);
    });

    it("stays in the session when leaving is cancelled", async () => {
      answerConfirm(false);
      const { wrapper, mutations } = mountMenu({ setup: inLiveSession });
      await wrapper.find(".session").trigger("click");
      expect(mutations).toEqual([]);
    });
  });

  it("opens and closes with the gear", async () => {
    const { wrapper, mutations } = mountMenu();
    expect(wrapper.find(".menu").classes()).not.toContain("open");
    await icon(wrapper, "gear").trigger("click");
    expect(types(mutations)).toEqual(["toggleMenu"]);
    expect(wrapper.find(".menu").classes()).toContain("open");
  });

  it("has no players tab for spectators", () => {
    const { wrapper } = mountMenu({ spectator: true });
    expect(wrapper.find(`.tabs [data-icon="users"]`).exists()).toBe(false);
  });

  describe("grimoire tab", () => {
    it("offers the basic settings before there are players", () => {
      const { wrapper } = mountMenu();
      expect(headline(wrapper)).toBe("Grimoire");
      expect(menuItems(wrapper)).toEqual([
        "Switch to Night[S]",
        "Background image",
        "Disable Animations",
        "Mute Sounds",
      ]);
    });

    it("adds the player settings once there are players", () => {
      const { wrapper } = mountMenu({ names: NAMES });
      expect(menuItems(wrapper)).toEqual([
        "Show[G]",
        "Switch to Night[S]",
        "Night order",
        "Zoom 100%",
        "Background image",
        "Disable Animations",
        "Mute Sounds",
      ]);
    });

    it("hides the night switch from spectators", () => {
      const { wrapper } = mountMenu({ spectator: true });
      expect(menuItems(wrapper)).not.toContain("Switch to Night[S]");
    });

    it("hides and shows the grimoire", async () => {
      const { wrapper, mutations } = mountMenu({ names: NAMES });
      await clickItem(wrapper, "Show");
      expect(types(mutations)).toEqual(["toggleGrimoire"]);
      expect(menuItems(wrapper)[0]).toBe("Hide[G]");
    });

    it("switches to night and clears the marked player", async () => {
      const { wrapper, mutations } = mountMenu();
      await clickItem(wrapper, "Switch to Night");
      expect(mutations).toEqual([
        { type: "toggleNight", payload: undefined },
        { type: "session/setMarkedPlayer", payload: -1 },
      ]);
      expect(menuItems(wrapper)[0]).toBe("Switch to Day[S]");
    });

    it("switches back to day", async () => {
      const { wrapper, mutations } = mountMenu({
        setup: (store) => store.commit("toggleNight", true),
      });
      await clickItem(wrapper, "Switch to Day");
      expect(mutations).toEqual([{ type: "toggleNight", payload: undefined }]);
    });

    it("toggles the night order and shows whether it is on", async () => {
      const { wrapper, mutations } = mountMenu({ names: NAMES });
      expect(icon(wrapper, "square-check").exists()).toBe(true);
      await clickItem(wrapper, "Night order");
      expect(types(mutations)).toEqual(["toggleNightOrder"]);
      expect(icon(wrapper, "square-check").exists()).toBe(false);
    });

    it("zooms in and out", async () => {
      const { wrapper, mutations } = mountMenu({ names: NAMES });
      await icon(wrapper, "magnifying-glass-plus").trigger("click");
      expect(menuItems(wrapper)).toContain("Zoom 110%");
      await icon(wrapper, "magnifying-glass-minus").trigger("click");
      await icon(wrapper, "magnifying-glass-minus").trigger("click");
      expect(menuItems(wrapper)).toContain("Zoom 90%");
      expect(mutations.map(({ payload }) => payload)).toEqual([1, 0, -1]);
    });

    it.each([
      ["https://example.com/bg.png", "https://example.com/bg.png"],
      ["", ""],
    ])("sets the background image to %j", async (answer, background) => {
      answerPrompt(answer);
      const { wrapper, mutations } = mountMenu();
      await clickItem(wrapper, "Background image");
      expect(mutations).toEqual([
        { type: "setBackground", payload: background },
      ]);
    });

    it("keeps the background image when the prompt is cancelled", async () => {
      answerPrompt(null);
      const { wrapper, mutations } = mountMenu();
      await clickItem(wrapper, "Background image");
      expect(mutations).toEqual([]);
    });

    it.each([
      ["Disable Animations", "toggleStatic"],
      ["Mute Sounds", "toggleMuted"],
    ])("toggles %s", async (label, type) => {
      const { wrapper, mutations } = mountMenu();
      await clickItem(wrapper, label);
      expect(types(mutations)).toEqual([type]);
    });

    describe("custom images", () => {
      const withCustomScript = (store) =>
        store.commit("setEdition", { id: "custom", name: "My Script" });

      it("are only offered for unofficial scripts", () => {
        expect(menuItems(mountMenu().wrapper)).not.toContain(
          "Show Custom Images",
        );
        expect(
          menuItems(mountMenu({ setup: withCustomScript }).wrapper),
        ).toContain("Show Custom Images");
      });

      it("are allowed after a warning is confirmed", async () => {
        answerConfirm(true);
        const { wrapper, mutations } = mountMenu({ setup: withCustomScript });
        await clickItem(wrapper, "Show Custom Images");
        expect(window.confirm.mock.calls[0][0]).toMatch(
          /track your IP address/,
        );
        expect(mutations).toEqual([
          { type: "toggleImageOptIn", payload: undefined },
        ]);
      });

      it("stay off when the warning is declined", async () => {
        answerConfirm(false);
        const { wrapper, mutations } = mountMenu({ setup: withCustomScript });
        await clickItem(wrapper, "Show Custom Images");
        expect(mutations).toEqual([]);
      });

      it("are turned off without a warning", async () => {
        const confirm = answerConfirm(true);
        const { wrapper, mutations } = mountMenu({
          setup: (store) => {
            withCustomScript(store);
            store.commit("toggleImageOptIn", true);
          },
        });
        await clickItem(wrapper, "Show Custom Images");
        expect(confirm).not.toHaveBeenCalled();
        expect(mutations).toEqual([
          { type: "toggleImageOptIn", payload: undefined },
        ]);
      });
    });
  });

  describe("session tab", () => {
    it("offers to host or join outside a live session", async () => {
      const { wrapper } = mountMenu();
      await openTab(wrapper, "session");
      expect(headline(wrapper)).toBe("Live Session");
      expect(menuItems(wrapper)).toEqual([
        "Host (Storyteller)[H]",
        "Join (Player)[J]",
      ]);
    });

    it("hosts a new session with an id only this browser can host, and copies the player link", async () => {
      const prompt = vi.spyOn(window, "prompt");
      const { wrapper, mutations } = mountMenu();
      await openTab(wrapper, "session");
      await clickItem(wrapper, "Host");
      await vi.waitFor(() => expect(mutations).toHaveLength(3));
      const sessionId = mutations[2].payload;
      expect(prompt).not.toHaveBeenCalled();
      expect(sessionId).toMatch(/^[0-9a-f]{20}$/);
      expect(mutations).toEqual([
        { type: "session/clearVoteHistory", payload: undefined },
        { type: "session/setSpectator", payload: false },
        { type: "session/setSessionId", payload: sessionId },
      ]);
      expect(hostKeyFor(sessionId)).toMatch(/^[0-9a-f]{64}$/);
      expect(writeText).toHaveBeenCalledWith(
        `${window.location.href.split("#")[0]}#${sessionId}`,
      );
    });

    it("hosts a different session each time", async () => {
      const hosted = async () => {
        const { wrapper, mutations } = mountMenu();
        await openTab(wrapper, "session");
        await clickItem(wrapper, "Host");
        await vi.waitFor(() => expect(mutations).toHaveLength(3));
        return mutations[2].payload;
      };
      expect(await hosted()).not.toBe(await hosted());
    });

    it("joins a session as a player with the grimoire hidden", async () => {
      answerPrompt("mygame");
      const { wrapper, mutations } = mountMenu();
      await openTab(wrapper, "session");
      await clickItem(wrapper, "Join");
      expect(window.prompt.mock.calls[0][0]).toBe(
        "Paste the player link, or the session ID, of the session you want to join",
      );
      expect(mutations).toEqual([
        { type: "session/clearVoteHistory", payload: undefined },
        { type: "session/setSpectator", payload: true },
        { type: "toggleGrimoire", payload: false },
        { type: "session/setSessionId", payload: "mygame" },
      ]);
    });

    it("joins the session from a pasted player link", async () => {
      answerPrompt("https://letsrerack.com/#mygame");
      const { wrapper, mutations } = mountMenu();
      await openTab(wrapper, "session");
      await clickItem(wrapper, "Join");
      expect(mutations).toContainEqual({
        type: "session/setSessionId",
        payload: "mygame",
      });
    });

    it.each([null, ""])(
      "does nothing when the join prompt returns %j",
      async (answer) => {
        answerPrompt(answer);
        const { wrapper, mutations } = mountMenu();
        await openTab(wrapper, "session");
        await clickItem(wrapper, "Join");
        expect(mutations).toEqual([]);
      },
    );

    describe("while hosting", () => {
      const hosting = (more = () => {}) => ({
        names: NAMES,
        setup: (store) => {
          inLiveSession(store);
          more(store);
        },
      });

      it("offers the host's session actions", async () => {
        const { wrapper } = mountMenu(
          hosting((store) => store.commit("session/setPing", 42)),
        );
        await openTab(wrapper, "session");
        expect(headline(wrapper)).toBe("Hosting");
        expect(menuItems(wrapper)).toEqual([
          "Delay to players 42ms",
          "Copy player link",
          "Send Characters",
          "Vote history[V]",
          "Leave Session game",
        ]);
      });

      it("copies the player link", async () => {
        const { wrapper } = mountMenu(hosting());
        await openTab(wrapper, "session");
        await clickItem(wrapper, "Copy player link");
        expect(writeText).toHaveBeenCalledWith(
          `${window.location.href.split("#")[0]}#game`,
        );
      });

      it("sends characters to seated players after confirming", async () => {
        vi.useFakeTimers();
        answerConfirm(true);
        const { wrapper, mutations } = mountMenu(hosting());
        await openTab(wrapper, "session");
        await clickItem(wrapper, "Send Characters");
        expect(mutations).toEqual([
          { type: "session/distributeRoles", payload: true },
        ]);
        vi.advanceTimersByTime(2000);
        expect(mutations).toEqual([
          { type: "session/distributeRoles", payload: true },
          { type: "session/distributeRoles", payload: false },
        ]);
      });

      it("doesn't send characters when cancelled", async () => {
        answerConfirm(false);
        const { wrapper, mutations } = mountMenu(hosting());
        await openTab(wrapper, "session");
        await clickItem(wrapper, "Send Characters");
        expect(mutations).toEqual([]);
      });

      it("opens the vote history", async () => {
        const { wrapper, mutations } = mountMenu(hosting());
        await openTab(wrapper, "session");
        await clickItem(wrapper, "Vote history");
        expect(mutations).toEqual([
          { type: "toggleModal", payload: "voteHistory" },
        ]);
      });

      it("leaves the session", async () => {
        answerConfirm(true);
        const { wrapper, mutations } = mountMenu(hosting());
        await openTab(wrapper, "session");
        await clickItem(wrapper, "Leave Session");
        expect(mutations).toEqual([
          { type: "session/setSpectator", payload: false },
          { type: "session/setSessionId", payload: "" },
        ]);
      });
    });

    describe("while playing", () => {
      const playing = (more = () => {}) => ({
        names: NAMES,
        spectator: true,
        setup: (store) => {
          inLiveSession(store);
          more(store);
        },
      });

      it("offers the player's session actions", async () => {
        const { wrapper } = mountMenu(
          playing((store) => store.commit("session/setPing", 42)),
        );
        await openTab(wrapper, "session");
        expect(headline(wrapper)).toBe("Playing");
        expect(menuItems(wrapper)).toEqual([
          "Delay to host 42ms",
          "Copy player link",
          "Leave Session game",
        ]);
      });

      it("offers the vote history once there is some", async () => {
        const { wrapper } = mountMenu(
          playing((store) => {
            store.commit("session/setVoteHistoryAllowed", true);
            withVoteHistory(1)(store);
          }),
        );
        await openTab(wrapper, "session");
        expect(menuItems(wrapper)).toContain("Vote history[V]");
      });
    });
  });

  describe("players tab", () => {
    it("offers to add players until there are 20", async () => {
      const { wrapper } = mountMenu();
      await openTab(wrapper, "players");
      expect(headline(wrapper)).toBe("Players");
      expect(menuItems(wrapper)).toEqual(["Add[A]"]);
      const full = mountMenu({
        names: Array.from({ length: 20 }, (_, i) => `Player ${i}`),
      }).wrapper;
      await openTab(full, "players");
      expect(menuItems(full)).toEqual(["Randomize", "Remove all"]);
    });

    it("adds a player with the entered name", async () => {
      answerPrompt("Zoe");
      const { wrapper, mutations } = mountMenu();
      await openTab(wrapper, "players");
      await clickItem(wrapper, "Add");
      expect(mutations).toEqual([{ type: "players/add", payload: "Zoe" }]);
    });

    it("doesn't add a player when the prompt is cancelled", async () => {
      answerPrompt(null);
      const { wrapper, mutations } = mountMenu();
      await openTab(wrapper, "players");
      await clickItem(wrapper, "Add");
      expect(mutations).toEqual([]);
    });

    it("offers to randomize once there are more than two players", async () => {
      const { wrapper } = mountMenu({ names: ["Alice", "Bob"] });
      await openTab(wrapper, "players");
      expect(menuItems(wrapper)).not.toContain("Randomize");
    });

    it("randomizes the seating after confirming", async () => {
      answerConfirm(true);
      const { wrapper, store, mutations } = mountMenu({ names: NAMES });
      await openTab(wrapper, "players");
      await clickItem(wrapper, "Randomize");
      expect(mutations.map(({ type }) => type)).toEqual(["players/set"]);
      expect(
        store.state.players.players.map(({ name }) => name).sort(),
      ).toEqual(NAMES);
    });

    it("doesn't randomize when cancelled", async () => {
      answerConfirm(false);
      const { wrapper, mutations } = mountMenu({ names: NAMES });
      await openTab(wrapper, "players");
      await clickItem(wrapper, "Randomize");
      expect(mutations).toEqual([]);
    });

    it("removes all players after confirming", async () => {
      answerConfirm(true);
      const { wrapper, mutations } = mountMenu({ names: NAMES });
      await openTab(wrapper, "players");
      await clickItem(wrapper, "Remove all");
      expect(mutations).toEqual([
        { type: "players/clear", payload: undefined },
      ]);
    });

    it("cancels a running nomination when removing all players", async () => {
      answerConfirm(true);
      const { wrapper, mutations } = mountMenu({
        names: NAMES,
        setup: (store) =>
          store.commit("session/nomination", { nomination: [0, 1] }),
      });
      await openTab(wrapper, "players");
      await clickItem(wrapper, "Remove all");
      expect(mutations).toEqual([
        { type: "session/nomination", payload: undefined },
        { type: "players/clear", payload: undefined },
      ]);
    });

    it("keeps the players when removing is cancelled", async () => {
      answerConfirm(false);
      const { wrapper, mutations } = mountMenu({ names: NAMES });
      await openTab(wrapper, "players");
      await clickItem(wrapper, "Remove all");
      expect(mutations).toEqual([]);
    });
  });

  describe("characters tab", () => {
    it("offers the storyteller's character actions", async () => {
      const { wrapper } = mountMenu({ names: NAMES });
      await openTab(wrapper, "characters");
      expect(headline(wrapper)).toBe("Characters");
      expect(menuItems(wrapper)).toEqual([
        "Select Edition [E]",
        "Choose & Assign [C]",
        "Add Fabled",
        "Remove all",
      ]);
    });

    it("offers to assign characters once there are at least five players", async () => {
      const { wrapper } = mountMenu({ names: NAMES.slice(0, 4) });
      await openTab(wrapper, "characters");
      expect(menuItems(wrapper)).not.toContain("Choose & Assign [C]");
    });

    it("only lets spectators clear their own notes on roles", async () => {
      const { wrapper } = mountMenu({ names: NAMES, spectator: true });
      await openTab(wrapper, "characters");
      expect(menuItems(wrapper)).toEqual(["Remove all"]);
    });

    it.each([
      ["Select Edition", "edition"],
      ["Choose & Assign", "roles"],
      ["Add Fabled", "fabled"],
    ])("%s opens its dialog", async (label, modal) => {
      const { wrapper, mutations } = mountMenu({ names: NAMES });
      await openTab(wrapper, "characters");
      await clickItem(wrapper, label);
      expect(mutations).toEqual([{ type: "toggleModal", payload: modal }]);
    });

    it("removes all roles after confirming", async () => {
      answerConfirm(true);
      const { wrapper, mutations } = mountMenu({ names: NAMES });
      await openTab(wrapper, "characters");
      await clickItem(wrapper, "Remove all");
      expect(mutations.map(({ type }) => type)).toContain("players/set");
    });

    it("keeps the roles when removing is cancelled", async () => {
      answerConfirm(false);
      const { wrapper, mutations } = mountMenu({ names: NAMES });
      await openTab(wrapper, "characters");
      await clickItem(wrapper, "Remove all");
      expect(mutations).toEqual([]);
    });
  });

  describe("help tab", () => {
    it.each([
      ["Reference Sheet", "reference"],
      ["Night Order Sheet", "nightOrder"],
      ["Game State JSON", "gameState"],
    ])("%s opens its dialog", async (label, modal) => {
      const { wrapper, mutations } = mountMenu();
      await openTab(wrapper, "help");
      await clickItem(wrapper, label);
      expect(mutations).toEqual([{ type: "toggleModal", payload: modal }]);
    });

    it("links to the source code", async () => {
      const { wrapper } = mountMenu();
      await openTab(wrapper, "help");
      expect(wrapper.find("a").attributes("href")).toBe(
        "https://github.com/Spawnbroker/townsquare",
      );
    });
  });
});
