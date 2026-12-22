import { describe, expect, it } from "vitest";
import { mountComponent } from "../../helpers/mount";
import ReferenceModal from "../../../../src/components/modals/ReferenceModal.vue";

const mountReference = ({ open = true, setup = () => {} } = {}) =>
  mountComponent(ReferenceModal, {
    setupStore: (store) => {
      if (open) store.commit("toggleModal", "reference");
      setup(store);
    },
  });

const customScript =
  (ids, name = "Mine") =>
  (store) => {
    store.commit(
      "setCustomRoles",
      ids.map((id) => (typeof id === "string" ? { id } : id)),
    );
    store.commit("setEdition", { id: "custom", name });
  };

const addPlayer = (store, name, roleId) => {
  store.commit("players/add", name);
  const { players } = store.state.players;
  store.commit("players/update", {
    player: players[players.length - 1],
    property: "role",
    value: roleId ? store.state.roles.get(roleId) : {},
  });
};

const heading = (wrapper) => wrapper.find("h3").text().replace(/\s+/g, " ");

const teams = (wrapper) =>
  wrapper.findAll(".team h4").wrappers.map((h4) => h4.text());

const team = (wrapper, name) => wrapper.find(`.team.${name}`);

const entries = (wrapper, teamName) =>
  team(wrapper, teamName)
    .findAll("li")
    .wrappers.filter((li) => li.find(".name").exists());

const entry = (wrapper, teamName, name) =>
  entries(wrapper, teamName).find((li) => li.find(".name").text() === name);

describe("ReferenceModal", () => {
  describe("visibility", () => {
    it("is hidden until opened", () => {
      const { wrapper } = mountReference({ open: false });
      expect(wrapper.find(".characters").exists()).toBe(false);
    });

    it("closes from the dialog's close button", async () => {
      const { wrapper, mutations } = mountReference();
      await wrapper
        .find('.icon-stub[data-icon="times-circle"]')
        .trigger("click");
      expect(mutations).toEqual([
        { type: "toggleModal", payload: "reference" },
      ]);
    });

    it("switches to the night order", async () => {
      const { wrapper, mutations } = mountReference();
      await wrapper.find('.icon-stub[data-icon="cloud-moon"]').trigger("click");
      expect(mutations).toEqual([
        { type: "toggleModal", payload: "nightOrder" },
      ]);
    });
  });

  describe("heading", () => {
    it("names the edition", () => {
      const { wrapper } = mountReference();
      expect(heading(wrapper)).toBe("Character Reference Trouble Brewing");
    });

    it("falls back to Custom Script for an unnamed script", () => {
      const { wrapper } = mountReference({
        setup: (store) => store.commit("setEdition", { id: "custom" }),
      });
      expect(heading(wrapper)).toBe("Character Reference Custom Script");
    });
  });

  describe("characters", () => {
    it("groups the script's characters by team, without travelers", () => {
      const { wrapper } = mountReference();
      expect(teams(wrapper)).toEqual([
        "townsfolk",
        "outsider",
        "minion",
        "demon",
      ]);
      expect(
        entries(wrapper, "minion").map((li) => li.find(".name").text()),
      ).toEqual(["Poisoner", "Spy", "Scarlet Woman", "Baron"]);
    });

    it("shows each character's ability and icon", () => {
      const { wrapper } = mountReference();
      const imp = entry(wrapper, "demon", "Imp");
      expect(imp.find(".ability").text()).toMatch(
        /^Each night\*, choose a player: they die\./,
      );
      expect(imp.find(".icon").attributes("style")).toContain("icons/imp.png");
    });

    it("follows the script, including teams it leaves out", () => {
      const { wrapper } = mountReference({
        setup: customScript(["washerwoman", "dreamer", "imp"], "Small"),
      });
      expect(heading(wrapper)).toBe("Character Reference Small");
      expect(teams(wrapper)).toEqual(["townsfolk", "demon"]);
      expect(
        entries(wrapper, "townsfolk").map((li) => li.find(".name").text()),
      ).toEqual(["Washerwoman", "Dreamer"]);
    });

    it("shows a custom character's own image when custom images are allowed", () => {
      const custom = {
        id: "mycustom",
        name: "My Custom",
        ability: "Does things.",
        team: "townsfolk",
        image: "https://example.com/c.png",
      };
      const allowed = mountReference({
        setup: (store) => {
          customScript([custom])(store);
          store.commit("toggleImageOptIn", true);
        },
      }).wrapper;
      expect(
        entry(allowed, "townsfolk", "My Custom")
          .find(".icon")
          .attributes("style"),
      ).toContain("https://example.com/c.png");
      const notAllowed = mountReference({
        setup: customScript([custom]),
      }).wrapper;
      expect(
        entry(notAllowed, "townsfolk", "My Custom")
          .find(".icon")
          .attributes("style"),
      ).toContain("icons/good.png");
    });
  });

  describe("players", () => {
    it("aren't shown before anyone has a character", () => {
      const { wrapper } = mountReference({
        setup: (store) => addPlayer(store, "Alice"),
      });
      expect(wrapper.find(".player").exists()).toBe(false);
    });

    it("are listed next to the characters they play", () => {
      const { wrapper } = mountReference({
        setup: (store) => {
          addPlayer(store, "Alice", "empath");
          addPlayer(store, "Bob", "empath");
          addPlayer(store, "Carol", "imp");
        },
      });
      expect(entry(wrapper, "townsfolk", "Empath").find(".player").text()).toBe(
        "Alice, Bob",
      );
      expect(entry(wrapper, "demon", "Imp").find(".player").text()).toBe(
        "Carol",
      );
      expect(entry(wrapper, "minion", "Spy").find(".player").text()).toBe("");
    });

    it("leave out travelers", () => {
      const { wrapper } = mountReference({
        setup: (store) => addPlayer(store, "Dave", "thief"),
      });
      expect(wrapper.find(".player").exists()).toBe(false);
    });
  });

  describe("jinxes", () => {
    it("aren't shown when no jinxed characters share the script", () => {
      const { wrapper } = mountReference();
      expect(wrapper.find(".jinxed").exists()).toBe(false);
    });

    it("explain each jinx between characters on the script", () => {
      const { wrapper } = mountReference({
        setup: customScript(["chambermaid", "mathematician", "lunatic", "imp"]),
      });
      const jinxes = wrapper
        .findAll(".jinxed li")
        .wrappers.filter((li) => li.find(".name").exists());
      expect(jinxes.map((li) => li.find(".name").text())).toEqual([
        "Mathematician & Chambermaid",
        "Mathematician & Lunatic",
      ]);
      expect(jinxes[0].find(".ability").text()).toMatch(
        /^The Chambermaid can detect if the Mathematician will wake tonight/,
      );
      const icons = jinxes[0].findAll(".icon").wrappers;
      expect(icons[0].attributes("style")).toContain("icons/mathematician.png");
      expect(icons[1].attributes("style")).toContain("icons/chambermaid.png");
    });

    it("leave out jinxes with characters that aren't on the script", () => {
      const { wrapper } = mountReference({
        setup: customScript(["chambermaid", "imp"]),
      });
      expect(wrapper.find(".jinxed").exists()).toBe(false);
    });
  });
});
