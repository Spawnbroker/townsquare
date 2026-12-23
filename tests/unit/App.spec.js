import { afterEach, describe, expect, it, vi } from "vitest";
import { mountComponent } from "./helpers/mount";
import App from "../../src/App.vue";
import Intro from "../../src/components/Intro.vue";
import TownInfo from "../../src/components/TownInfo.vue";
import Vote from "../../src/components/Vote.vue";
import { version } from "../../package.json";

// Menu stays real: the keyboard shortcuts call its methods. The other children have their own specs.
const STUBS = [
  "Intro",
  "TownInfo",
  "Vote",
  "TownSquare",
  "EditionModal",
  "FabledModal",
  "RolesModal",
  "ReferenceModal",
  "NightOrderModal",
  "VoteHistoryModal",
  "GameStateModal",
  "Gradients",
];

const mountApp = ({ players = 0, spectator = false, setup = () => {} } = {}) =>
  mountComponent(App, {
    stubs: Object.fromEntries(STUBS.map((name) => [name, true])),
    setupStore: (store) => {
      for (let i = 0; i < players; i++) {
        store.commit("players/add", `Player ${i}`);
      }
      store.commit("session/setSpectator", spectator);
      setup(store);
    },
  });

const press = async (wrapper, key, modifiers = {}) => {
  await wrapper.trigger("keyup", { key, ...modifiers });
};

const inLiveSession = (store) => store.commit("session/setSessionId", "game");

const answerPrompt = (answer) =>
  vi.spyOn(window, "prompt").mockReturnValue(answer);
const answerConfirm = (answer) =>
  vi.spyOn(window, "confirm").mockReturnValue(answer);

afterEach(() => {
  vi.restoreAllMocks();
});

describe("App", () => {
  describe("centre panel", () => {
    it("shows the intro before there are players", () => {
      const { wrapper } = mountApp();
      expect(wrapper.findComponent(Intro).exists()).toBe(true);
      expect(wrapper.findComponent(TownInfo).exists()).toBe(false);
      expect(wrapper.findComponent(Vote).exists()).toBe(false);
    });

    it("shows the town info once there are players", () => {
      const { wrapper } = mountApp({ players: 5 });
      expect(wrapper.findComponent(Intro).exists()).toBe(false);
      expect(wrapper.findComponent(TownInfo).exists()).toBe(true);
      expect(wrapper.findComponent(Vote).exists()).toBe(false);
    });

    it("shows the vote during a nomination", () => {
      const { wrapper } = mountApp({
        players: 5,
        setup: (store) =>
          store.commit("session/nomination", { nomination: [0, 1] }),
      });
      expect(wrapper.findComponent(Intro).exists()).toBe(false);
      expect(wrapper.findComponent(TownInfo).exists()).toBe(false);
      expect(wrapper.findComponent(Vote).exists()).toBe(true);
    });

    // the panels share one transition, which can only hold one of them at a time
    it("shows only the intro when a nomination outlives the players", () => {
      const { wrapper } = mountApp({
        setup: (store) =>
          store.commit("session/nomination", { nomination: [0, 1] }),
      });
      expect(wrapper.findComponent(Intro).exists()).toBe(true);
      expect(wrapper.findComponent(TownInfo).exists()).toBe(false);
      expect(wrapper.findComponent(Vote).exists()).toBe(false);
    });

    it("switches panels as players join and a nomination starts and ends", async () => {
      const { wrapper, store } = mountApp();
      store.commit("players/add", "Alice");
      store.commit("players/add", "Bob");
      await wrapper.vm.$nextTick();
      expect(wrapper.findComponent(Intro).exists()).toBe(false);
      expect(wrapper.findComponent(TownInfo).exists()).toBe(true);
      store.commit("session/nomination", { nomination: [0, 1] });
      await wrapper.vm.$nextTick();
      expect(wrapper.findComponent(Vote).exists()).toBe(true);
      expect(wrapper.findComponent(TownInfo).exists()).toBe(false);
      store.commit("session/nomination");
      await wrapper.vm.$nextTick();
      expect(wrapper.findComponent(TownInfo).exists()).toBe(true);
      expect(wrapper.findComponent(Vote).exists()).toBe(false);
    });
  });

  describe("appearance", () => {
    it("darkens at night and drops animations when they are disabled", () => {
      const { wrapper } = mountApp({
        setup: (store) => {
          store.commit("toggleNight", true);
          store.commit("toggleStatic", true);
        },
      });
      expect(wrapper.classes()).toEqual(
        expect.arrayContaining(["night", "static"]),
      );
    });

    it("shows a custom background image", () => {
      const { wrapper } = mountApp({
        setup: (store) =>
          store.commit("setBackground", "https://example.com/bg.png"),
      });
      expect(wrapper.attributes("style")).toContain(
        'url("https://example.com/bg.png")',
      );
      expect(wrapper.find("video").exists()).toBe(false);
    });

    it.each(["mp4", "webm", "MP4"])(
      "plays a custom background video ending in .%s",
      (extension) => {
        const url = `https://example.com/bg.${extension}`;
        const { wrapper } = mountApp({
          setup: (store) => store.commit("setBackground", url),
        });
        expect(wrapper.find("video").attributes("src")).toBe(url);
      },
    );

    it("shows the version", () => {
      const { wrapper } = mountApp();
      expect(wrapper.find("#version").text()).toBe(`v${version}`);
    });
  });

  describe("keyboard shortcuts", () => {
    it.each([
      ["g", "toggleGrimoire", undefined],
      ["r", "toggleModal", "reference"],
      ["n", "toggleModal", "nightOrder"],
      ["e", "toggleModal", "edition"],
      ["c", "toggleModal", "roles"],
      ["v", "toggleModal", "voteHistory"],
      ["Escape", "toggleModal", undefined],
    ])("%s commits %s %s", async (key, type, payload) => {
      const { wrapper, mutations } = mountApp();
      await press(wrapper, key);
      expect(mutations).toEqual([{ type, payload }]);
    });

    it("ignores the case of the key", async () => {
      const { wrapper, mutations } = mountApp();
      await press(wrapper, "G");
      expect(mutations).toEqual([
        { type: "toggleGrimoire", payload: undefined },
      ]);
    });

    it.each([{ ctrlKey: true }, { metaKey: true }])(
      "leaves keys alone when combined with %j, e.g. for copy and paste",
      async (modifiers) => {
        const { wrapper, mutations } = mountApp();
        await press(wrapper, "c", modifiers);
        expect(mutations).toEqual([]);
      },
    );

    it("ignores other keys", async () => {
      const { wrapper, mutations } = mountApp();
      await press(wrapper, "x");
      expect(mutations).toEqual([]);
    });

    it("switches to night with S", async () => {
      const { wrapper, mutations } = mountApp();
      await press(wrapper, "s");
      expect(mutations).toEqual([
        { type: "toggleNight", payload: undefined },
        { type: "session/setMarkedPlayer", payload: -1 },
      ]);
    });

    describe("adding a player with A", () => {
      it("adds a player with the entered name", async () => {
        answerPrompt("Zoe");
        const { wrapper, mutations } = mountApp();
        await press(wrapper, "a");
        expect(mutations).toEqual([{ type: "players/add", payload: "Zoe" }]);
      });

      it("doesn't add a 21st player", async () => {
        const prompt = answerPrompt("Zoe");
        const { wrapper, mutations } = mountApp({ players: 20 });
        await press(wrapper, "a");
        expect(prompt).not.toHaveBeenCalled();
        expect(mutations).toEqual([]);
      });
    });

    describe("hosting with H", () => {
      it("hosts a session", async () => {
        const writeText = vi.fn();
        Object.defineProperty(navigator, "clipboard", {
          value: { writeText },
          configurable: true,
        });
        const { wrapper, store } = mountApp();
        await press(wrapper, "h");
        await vi.waitFor(() =>
          expect(store.state.session.sessionId).toMatch(/^[0-9a-f]{20}$/),
        );
        expect(store.state.session.isSpectator).toBe(false);
        expect(writeText).toHaveBeenCalledWith(
          `${window.location.href.split("#")[0]}#${
            store.state.session.sessionId
          }`,
        );
      });

      it("does nothing while already in a session", async () => {
        const { wrapper, mutations } = mountApp({ setup: inLiveSession });
        await press(wrapper, "h");
        await new Promise((resolve) => setTimeout(resolve, 10));
        expect(mutations).toEqual([]);
      });
    });

    describe("joining with J", () => {
      it("joins a session", async () => {
        answerPrompt("mygame");
        const { wrapper, mutations } = mountApp();
        await press(wrapper, "j");
        expect(mutations).toContainEqual({
          type: "session/setSessionId",
          payload: "mygame",
        });
      });

      it("offers to leave while already in a session", async () => {
        const prompt = answerPrompt("othergame");
        answerConfirm(true);
        const { wrapper, mutations } = mountApp({ setup: inLiveSession });
        await press(wrapper, "j");
        expect(prompt).not.toHaveBeenCalled();
        expect(window.confirm).toHaveBeenCalledWith(
          "Are you sure you want to leave the active live game?",
        );
        expect(mutations).toEqual([
          { type: "session/setSpectator", payload: false },
          { type: "session/setSessionId", payload: "" },
        ]);
      });
    });

    describe("as a spectator", () => {
      it.each(["e", "c", "s"])("ignores %s", async (key) => {
        const { wrapper, mutations } = mountApp({ spectator: true });
        await press(wrapper, key);
        expect(mutations).toEqual([]);
      });

      it("can't add players with A", async () => {
        const prompt = answerPrompt("Zoe");
        const { wrapper, mutations } = mountApp({ spectator: true });
        await press(wrapper, "a");
        expect(prompt).not.toHaveBeenCalled();
        expect(mutations).toEqual([]);
      });

      it("only opens the vote history with V once there is some", async () => {
        const { wrapper, mutations } = mountApp({ spectator: true });
        await press(wrapper, "v");
        expect(mutations).toEqual([]);

        const withHistory = mountApp({
          players: 5,
          spectator: true,
          setup: (store) => {
            store.commit("session/nomination", {
              nomination: [0, 1],
              lockedVote: 6,
            });
            store.commit("session/addHistory", store.state.players.players);
            store.commit("session/nomination");
          },
        });
        await press(withHistory.wrapper, "v");
        expect(withHistory.mutations).toEqual([
          { type: "toggleModal", payload: "voteHistory" },
        ]);
      });
    });
  });
});
