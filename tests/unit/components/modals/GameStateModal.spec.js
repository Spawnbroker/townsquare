import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mountComponent } from "../../helpers/mount";
import GameStateModal from "../../../../src/components/modals/GameStateModal.vue";

const mountGameStateModal = ({ spectator = false, setup = () => {} } = {}) =>
  mountComponent(GameStateModal, {
    setupStore: (store) => {
      store.commit("session/setSpectator", spectator);
      store.commit("toggleModal", "gameState");
      setup(store);
    },
  });

const shownState = (wrapper) =>
  JSON.parse(wrapper.find("textarea").element.value);

const button = (wrapper, label) =>
  wrapper.findAll(".button").wrappers.find((b) => b.text() === label);

const playerAt = (store, index) => store.state.players.players[index];

const aGame = (store) => {
  store.commit("players/add", "Alice");
  store.commit("players/add", "Bob");
  store.commit("players/update", {
    player: playerAt(store, 0),
    property: "role",
    value: store.state.roles.get("imp"),
  });
  store.commit("players/update", {
    player: playerAt(store, 1),
    property: "isDead",
    value: true,
  });
  store.commit("players/setBluff", {
    index: 0,
    role: store.state.roles.get("chef"),
  });
  store.commit("players/setFabled", {
    fabled: store.state.fabled.get("angel"),
  });
};

const NEW_GAME = {
  bluffs: ["grandmother", "sailor"],
  edition: { id: "bmr" },
  roles: "",
  fabled: [{ id: "doomsayer" }],
  players: [
    {
      name: "Zoe",
      id: "",
      role: "pukka",
      reminders: [],
      isVoteless: false,
      isDead: true,
      pronouns: "they/them",
    },
  ],
};

let writeText;
let alert;

beforeEach(() => {
  writeText = vi.fn();
  Object.defineProperty(navigator, "clipboard", {
    value: { writeText },
    configurable: true,
  });
  alert = vi.spyOn(window, "alert").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("GameStateModal", () => {
  it("is hidden until opened", () => {
    const { wrapper } = mountComponent(GameStateModal);
    expect(wrapper.find(".game-state").exists()).toBe(false);
  });

  it("closes from the dialog's close button", async () => {
    const { wrapper, mutations } = mountGameStateModal();
    await wrapper.find('.icon-stub[data-icon="times-circle"]').trigger("click");
    expect(mutations).toEqual([{ type: "toggleModal", payload: "gameState" }]);
  });

  describe("showing the game state", () => {
    it("shows an official game with characters as IDs", () => {
      const { wrapper } = mountGameStateModal({ setup: aGame });
      expect(shownState(wrapper)).toEqual({
        bluffs: ["chef"],
        edition: { id: "tb" },
        roles: "",
        fabled: [{ id: "angel" }],
        players: [
          {
            name: "Alice",
            id: "",
            role: "imp",
            reminders: [],
            isVoteless: false,
            isDead: false,
            pronouns: "",
          },
          {
            name: "Bob",
            id: "",
            role: {},
            reminders: [],
            isVoteless: false,
            isDead: true,
            pronouns: "",
          },
        ],
      });
    });

    it("includes a custom script and its custom characters", () => {
      const { wrapper } = mountGameStateModal({
        setup: (store) => {
          store.commit("setCustomRoles", [
            { id: "washerwoman" },
            {
              id: "mycustom",
              name: "My Custom",
              ability: "Does things.",
              team: "townsfolk",
            },
            {
              id: "myfable",
              name: "My Fable",
              ability: "Fabled things.",
              team: "fabled",
            },
          ]);
          store.commit("setEdition", { id: "custom", name: "Mine" });
          store.commit("players/setFabled", {
            fabled: store.state.fabled.get("myfable"),
          });
        },
      });
      const state = shownState(wrapper);
      expect(state.edition).toEqual({ id: "custom", name: "Mine" });
      expect(state.roles[0]).toEqual({ id: "washerwoman" });
      expect(Object.values(state.roles[1])).toEqual(
        expect.arrayContaining(["mycustom", "My Custom", "Does things."]),
      );
      expect(state.fabled[0]).toEqual(
        expect.objectContaining({ id: "myfable", name: "My Fable" }),
      );
    });

    it("selects all of the text when clicked, ready to copy", async () => {
      const { wrapper } = mountGameStateModal({ setup: aGame });
      const textarea = wrapper.find("textarea");
      await textarea.trigger("click");
      expect(textarea.element.selectionStart).toBe(0);
      expect(textarea.element.selectionEnd).toBe(textarea.element.value.length);
    });

    it("keeps typing in the text box from reaching the keyboard shortcuts", async () => {
      const { wrapper } = mountGameStateModal();
      const shortcuts = vi.fn();
      wrapper.element.addEventListener("keyup", shortcuts);
      await wrapper.find("textarea").trigger("keyup", { key: "g" });
      expect(shortcuts).not.toHaveBeenCalled();
    });
  });

  describe("copying", () => {
    it("copies the game state", async () => {
      const { wrapper } = mountGameStateModal({ setup: aGame });
      await button(wrapper, "Copy JSON").trigger("click");
      expect(writeText).toHaveBeenCalledWith(
        wrapper.find("textarea").element.value,
      );
    });

    it("copies the edited text after changes", async () => {
      const { wrapper } = mountGameStateModal({ setup: aGame });
      await wrapper.find("textarea").setValue('{"edited":true}');
      await button(wrapper, "Copy JSON").trigger("click");
      expect(writeText).toHaveBeenCalledWith('{"edited":true}');
    });
  });

  describe("loading", () => {
    const loadText = async (wrapper, text) => {
      await wrapper.find("textarea").setValue(text);
      await button(wrapper, "Load State").trigger("click");
    };

    it("isn't offered to spectators", () => {
      const { wrapper } = mountGameStateModal({ spectator: true });
      expect(button(wrapper, "Load State")).toBeUndefined();
      expect(button(wrapper, "Copy JSON")).toBeDefined();
    });

    it("replaces the game with the entered state and closes", async () => {
      const { wrapper, store, mutations } = mountGameStateModal({
        setup: aGame,
      });
      await loadText(wrapper, JSON.stringify(NEW_GAME));
      expect(mutations.map(({ type }) => type)).toEqual([
        "setEdition",
        "players/setBluff",
        "players/setBluff",
        "players/setFabled",
        "players/set",
        "toggleModal",
      ]);
      expect(store.state.edition.id).toBe("bmr");
      expect(store.state.players.bluffs.map(({ id }) => id)).toEqual([
        "grandmother",
        "sailor",
      ]);
      expect(store.state.players.fabled.map(({ id }) => id)).toEqual([
        "doomsayer",
      ]);
      const [zoe] = store.state.players.players;
      expect(store.state.players.players).toHaveLength(1);
      expect(zoe).toEqual(
        expect.objectContaining({
          name: "Zoe",
          isDead: true,
          pronouns: "they/them",
        }),
      );
      expect(zoe.role).toBe(store.state.roles.get("pukka"));
      expect(wrapper.find(".game-state").exists()).toBe(false);
    });

    it("loads custom characters before the players who use them", async () => {
      const { wrapper, store } = mountGameStateModal();
      await loadText(
        wrapper,
        JSON.stringify({
          ...NEW_GAME,
          bluffs: [],
          fabled: [],
          edition: { id: "custom", name: "Mine" },
          roles: [
            {
              id: "mycustom",
              name: "My Custom",
              ability: "Does things.",
              team: "townsfolk",
            },
          ],
          players: [{ ...NEW_GAME.players[0], role: "mycustom" }],
        }),
      );
      expect(store.state.edition).toEqual({ id: "custom", name: "Mine" });
      expect(playerAt(store, 0).role.name).toBe("My Custom");
    });

    it("finds official characters from other editions, and leaves unknown ones empty", async () => {
      const { wrapper, store } = mountGameStateModal();
      await loadText(
        wrapper,
        JSON.stringify({
          ...NEW_GAME,
          edition: { id: "tb" },
          bluffs: [],
          players: [
            { ...NEW_GAME.players[0], role: "pukka" },
            { ...NEW_GAME.players[0], role: "nonsense" },
          ],
        }),
      );
      expect(playerAt(store, 0).role.id).toBe("pukka");
      expect(playerAt(store, 1).role).toEqual({});
    });

    it("accepts fabled given by ID or as custom definitions", async () => {
      const custom = { id: "myfable", name: "My Fable", team: "fabled" };
      const { wrapper, store } = mountGameStateModal();
      await loadText(
        wrapper,
        JSON.stringify({ ...NEW_GAME, fabled: ["angel", custom] }),
      );
      expect(store.state.players.fabled).toEqual([
        store.state.fabled.get("angel"),
        custom,
      ]);
    });

    it("keeps the parts of the game the state leaves out", async () => {
      const { wrapper, store } = mountGameStateModal({ setup: aGame });
      await loadText(wrapper, JSON.stringify({ bluffs: ["nonsense"] }));
      expect(store.state.edition.id).toBe("tb");
      expect(store.state.players.fabled.map(({ id }) => id)).toEqual(["angel"]);
      expect(store.state.players.players.map(({ name }) => name)).toEqual([
        "Alice",
        "Bob",
      ]);
      expect(store.state.players.bluffs).toEqual([{}]);
    });

    it("loads a state without bluffs", async () => {
      const { wrapper, store } = mountGameStateModal({ setup: aGame });
      await loadText(wrapper, JSON.stringify({ edition: { id: "bmr" } }));
      expect(alert).not.toHaveBeenCalled();
      expect(store.state.edition.id).toBe("bmr");
      expect(store.state.players.bluffs.map(({ id }) => id)).toEqual(["chef"]);
      expect(wrapper.find(".game-state").exists()).toBe(false);
    });

    it("reloads the current state when nothing was edited", async () => {
      const { wrapper, store } = mountGameStateModal({ setup: aGame });
      await button(wrapper, "Load State").trigger("click");
      expect(store.state.players.players.map(({ name }) => name)).toEqual([
        "Alice",
        "Bob",
      ]);
      expect(playerAt(store, 0).role.id).toBe("imp");
    });

    it("explains when the text isn't valid JSON, and stays open", async () => {
      const { wrapper, mutations } = mountGameStateModal();
      await loadText(wrapper, "not json");
      expect(alert.mock.calls[0][0]).toMatch(
        /^Unable to parse JSON: SyntaxError/,
      );
      expect(mutations).toEqual([]);
      expect(wrapper.find(".game-state").exists()).toBe(true);
    });
  });
});
