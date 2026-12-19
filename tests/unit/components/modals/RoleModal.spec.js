import { describe, expect, it } from "vitest";
import { mountComponent } from "../../helpers/mount";
import RoleModal from "../../../../src/components/modals/RoleModal.vue";
import rolesJSON from "../../../../src/roles.json";

const TROUBLE_BREWING_SIZE = 27;

const allTravelers = rolesJSON
  .filter(({ team }) => team === "traveler")
  .map(({ id }) => id);

const mountRoles = ({
  playerIndex = 0,
  roles = [],
  open = true,
  setup = () => {},
} = {}) =>
  mountComponent(RoleModal, {
    propsData: { playerIndex },
    setupStore: (store) => {
      ["Alice", "Bob"].forEach((name, index) => {
        store.commit("players/add", name);
        if (roles[index]) {
          store.commit("players/update", {
            player: store.state.players.players[index],
            property: "role",
            value: store.state.roles.get(roles[index]),
          });
        }
      });
      if (open) store.commit("toggleModal", "role");
      setup(store);
    },
  });

const spectator = (store) => store.commit("session/setSpectator", true);

const isOpen = (wrapper) => wrapper.find("ul.tokens").exists();

const heading = (wrapper) => wrapper.find("h3").text().replace(/\s+/g, " ");

const tokens = (wrapper) => wrapper.findAll("ul.tokens li").wrappers;

const tokenIds = (wrapper) =>
  tokens(wrapper).map((li) =>
    li
      .find(".token")
      .classes()
      .filter((name) => name !== "token")
      .join(""),
  );

const token = (wrapper, id) =>
  tokens(wrapper).find((li) => li.find(".token").classes().includes(id));

const emptyToken = (wrapper) =>
  tokens(wrapper).find((li) => !li.find(".icon").exists());

const tab = (wrapper, name) =>
  wrapper
    .findAll(".button-group .button")
    .wrappers.find((button) => button.text() === name);

describe("RoleModal", () => {
  describe("visibility", () => {
    it("is hidden until opened", () => {
      const { wrapper } = mountRoles({ open: false });
      expect(isOpen(wrapper)).toBe(false);
    });

    it("closes from the dialog's close button", async () => {
      const { wrapper, mutations } = mountRoles();
      await wrapper
        .find('.icon-stub[data-icon="times-circle"]')
        .trigger("click");
      expect(mutations).toEqual([{ type: "toggleModal", payload: "role" }]);
    });
  });

  describe("choosing for a player", () => {
    it("names the player", () => {
      const { wrapper } = mountRoles({ playerIndex: 1 });
      expect(heading(wrapper)).toBe("Choose a new character for Bob");
    });

    it("offers every character on the script, travelers included, and no character", () => {
      const { wrapper } = mountRoles({ roles: ["imp"] });
      const ids = tokenIds(wrapper);
      expect(ids).toHaveLength(TROUBLE_BREWING_SIZE + 1);
      expect(ids).toEqual(
        expect.arrayContaining(["imp", "washerwoman", "thief"]),
      );
      expect(ids[ids.length - 1]).toBe("");
    });

    it("gives the player the chosen character and closes", async () => {
      const { wrapper, store, mutations } = mountRoles({ playerIndex: 1 });
      await token(wrapper, "empath").trigger("click");
      expect(store.state.players.players[1].role.id).toBe("empath");
      expect(store.state.players.players[0].role).toEqual({});
      expect(mutations.map(({ type }) => type)).toEqual([
        "players/update",
        "toggleModal",
      ]);
      expect(isOpen(wrapper)).toBe(false);
    });

    it("removes the player's character with the empty token", async () => {
      const { wrapper, store } = mountRoles({ roles: ["imp"] });
      await emptyToken(wrapper).trigger("click");
      expect(store.state.players.players[0].role).toEqual({});
    });

    it("lets a player note others' characters, but not give them a traveler", async () => {
      const { wrapper, store, mutations } = mountRoles({ setup: spectator });
      await token(wrapper, "thief").trigger("click");
      expect(mutations).toEqual([]);
      expect(isOpen(wrapper)).toBe(true);
      await token(wrapper, "empath").trigger("click");
      expect(store.state.players.players[0].role.id).toBe("empath");
    });
  });

  describe("travelers from other editions", () => {
    it("are on their own tab", async () => {
      const { wrapper } = mountRoles();
      expect(tab(wrapper, "Edition Roles").classes()).toContain("townsfolk");
      expect(tokenIds(wrapper)).not.toContain("bishop");
      await tab(wrapper, "Other Travelers").trigger("click");
      expect(tab(wrapper, "Other Travelers").classes()).toContain("townsfolk");
      expect(tokenIds(wrapper)).toContain("bishop");
      expect(tokenIds(wrapper)).not.toContain("imp");
      expect(tokenIds(wrapper)).not.toContain("thief");
      await tab(wrapper, "Edition Roles").trigger("click");
      expect(tokenIds(wrapper)).toContain("imp");
    });

    it("can be given to a player", async () => {
      const { wrapper, store } = mountRoles();
      await tab(wrapper, "Other Travelers").trigger("click");
      await token(wrapper, "bishop").trigger("click");
      expect(store.state.players.players[0].role.id).toBe("bishop");
      expect(isOpen(wrapper)).toBe(false);
    });

    it("aren't offered to players", () => {
      const { wrapper } = mountRoles({ setup: spectator });
      expect(wrapper.find(".button-group").exists()).toBe(false);
    });

    it("aren't offered for bluffs", () => {
      const { wrapper } = mountRoles({ playerIndex: -1 });
      expect(wrapper.find(".button-group").exists()).toBe(false);
    });

    it("aren't offered when the script already has every traveler", () => {
      const { wrapper } = mountRoles({
        setup: (store) => {
          store.commit(
            "setCustomRoles",
            [...allTravelers, "imp"].map((id) => ({ id })),
          );
          store.commit("setEdition", { id: "custom", name: "All travelers" });
        },
      });
      expect(wrapper.find(".button-group").exists()).toBe(false);
      expect(tokenIds(wrapper)).toContain("bishop");
    });

    it("start on the edition's characters the next time it opens", async () => {
      for (const leave of ["close", "choose"]) {
        const { wrapper, store } = mountRoles();
        await tab(wrapper, "Other Travelers").trigger("click");
        if (leave === "close") {
          await wrapper
            .find('.icon-stub[data-icon="times-circle"]')
            .trigger("click");
        } else {
          await token(wrapper, "bishop").trigger("click");
        }
        store.commit("toggleModal", "role");
        await wrapper.vm.$nextTick();
        expect(tokenIds(wrapper)).toContain("imp");
        expect(tokenIds(wrapper)).not.toContain("bishop");
      }
    });
  });

  describe("choosing a bluff", () => {
    it("says it's for bluffing", () => {
      const { wrapper } = mountRoles({ playerIndex: -1 });
      expect(heading(wrapper)).toBe("Choose a new character for bluffing");
    });

    it("leaves out characters players already have", () => {
      const { wrapper } = mountRoles({
        playerIndex: -1,
        roles: ["imp", "empath"],
      });
      const ids = tokenIds(wrapper);
      expect(ids).toHaveLength(TROUBLE_BREWING_SIZE - 2 + 1);
      expect(ids).not.toContain("imp");
      expect(ids).not.toContain("empath");
    });

    it("sets the chosen bluff slot and closes", async () => {
      const { wrapper, store } = mountRoles({ playerIndex: -3 });
      await token(wrapper, "chef").trigger("click");
      expect(store.state.players.bluffs[2].id).toBe("chef");
      expect(store.state.players.bluffs[0]).toEqual({});
      expect(store.state.players.players.map(({ role }) => role)).toEqual([
        {},
        {},
      ]);
      expect(isOpen(wrapper)).toBe(false);
    });
  });
});
