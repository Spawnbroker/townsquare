import { describe, expect, it } from "vitest";
import { mountComponent } from "../../helpers/mount";
import RolesModal from "../../../../src/components/modals/RolesModal.vue";

const TokenStub = {
  props: ["role"],
  template: "<span class='token-stub'>{{ role.name }}</span>",
};

const names = (count) => Array.from({ length: count }, (_, i) => `Player ${i}`);

// the modal picks its characters once mounted, so the lists render a tick later
const mountRolesModal = async ({
  players = 7,
  open = true,
  setup = () => {},
} = {}) => {
  const mounted = mountComponent(RolesModal, {
    stubs: { Token: TokenStub },
    setupStore: (store) => {
      names(players).forEach((name) => store.commit("players/add", name));
      if (open) store.commit("toggleModal", "roles");
      setup(store);
    },
  });
  await mounted.wrapper.vm.$nextTick();
  return mounted;
};

const asTraveler = (index) => (store) =>
  store.commit("players/update", {
    player: store.state.players.players[index],
    property: "role",
    value: { id: "beggar", name: "Beggar", team: "traveler" },
  });

const counts = (wrapper) =>
  Object.fromEntries(
    wrapper
      .findAll(".count")
      .wrappers.map((count) => [
        count.classes().find((c) => c !== "count"),
        count.text().replace(/\s+/g, " "),
      ]),
  );

const selected = (wrapper) =>
  wrapper.findAll("li.selected .token-stub").wrappers.map((t) => t.text());

const roleItems = (wrapper) =>
  wrapper.findAll(".tokens li:not(.count)").wrappers;

const isSelected = (item) => item.classes().includes("selected");

const role = (wrapper, name) =>
  roleItems(wrapper).find((li) => li.find(".token-stub").text() === name);

const firstUnselected = (wrapper, team) =>
  roleItems(wrapper).find(
    (li) => li.classes().includes(team) && !isSelected(li),
  );

const setSelected = async (wrapper, name, value) => {
  const item = role(wrapper, name);
  if (isSelected(item) !== value) await item.trigger("click");
};

const deselectAll = async (wrapper) => {
  for (const name of selected(wrapper)) {
    await setSelected(wrapper, name, false);
  }
};

const assignButton = (wrapper) =>
  wrapper.findAll(".button-group .button").at(0);

const icon = (element, name) => element.find(`.icon-stub[data-icon="${name}"]`);

describe("RolesModal", () => {
  describe("visibility", () => {
    it("is hidden until opened", async () => {
      const { wrapper } = await mountRolesModal({ open: false });
      expect(wrapper.find(".roles").exists()).toBe(false);
    });

    it("needs at least five players who aren't travelers", async () => {
      const { wrapper } = await mountRolesModal({
        players: 5,
        setup: asTraveler(0),
      });
      expect(wrapper.find(".roles").exists()).toBe(false);
    });

    it("closes from the dialog's close button", async () => {
      const { wrapper, mutations } = await mountRolesModal();
      await icon(wrapper, "circle-xmark").trigger("click");
      expect(mutations).toEqual([{ type: "toggleModal", payload: "roles" }]);
    });
  });

  describe("character selection", () => {
    it("counts only players who aren't travelers", async () => {
      const { wrapper } = await mountRolesModal({
        players: 8,
        setup: asTraveler(0),
      });
      expect(wrapper.find("h3").text()).toBe(
        "Select the characters for 7 players:",
      );
    });

    it("lists the script's characters by team, without travelers", async () => {
      const { wrapper, store } = await mountRolesModal();
      const teams = wrapper
        .findAll(".tokens")
        .wrappers.map((list) => list.find(".count").classes()[1]);
      expect(teams).toEqual(["townsfolk", "outsider", "minion", "demon"]);
      const townsfolk = [...store.state.roles.values()]
        .filter((r) => r.team === "townsfolk")
        .map((r) => r.name);
      expect(
        wrapper
          .findAll(".tokens")
          .at(0)
          .findAll(".token-stub")
          .wrappers.map((t) => t.text()),
      ).toEqual(townsfolk);
    });

    it.each([
      [
        5,
        {
          townsfolk: "3 / 3",
          outsider: "0 / 0",
          minion: "1 / 1",
          demon: "1 / 1",
        },
      ],
      [
        8,
        {
          townsfolk: "5 / 5",
          outsider: "1 / 1",
          minion: "1 / 1",
          demon: "1 / 1",
        },
      ],
      [
        15,
        {
          townsfolk: "9 / 9",
          outsider: "2 / 2",
          minion: "3 / 3",
          demon: "1 / 1",
        },
      ],
    ])("preselects a setup for %i players", async (players, expected) => {
      const { wrapper } = await mountRolesModal({ players });
      expect(counts(wrapper)).toEqual(expected);
    });

    it("preselects what it can from a script with too few characters", async () => {
      const { wrapper } = await mountRolesModal({
        setup: (store) => {
          store.commit("setCustomRoles", [
            { id: "washerwoman" },
            { id: "chef" },
            { id: "imp" },
          ]);
          store.commit("setEdition", { id: "custom" });
        },
      });
      expect(counts(wrapper)).toEqual({ townsfolk: "2 / 5", demon: "1 / 1" });
    });

    it("preselects different characters from the script", async () => {
      const { wrapper, store } = await mountRolesModal();
      const scriptNames = [...store.state.roles.values()].map((r) => r.name);
      const picks = selected(wrapper);
      expect(picks).toHaveLength(7);
      expect(new Set(picks).size).toBe(7);
      picks.forEach((name) => expect(scriptNames).toContain(name));
      expect(assignButton(wrapper).text()).toBe("Assign 7 characters randomly");
    });

    it("selects and deselects a character when clicked", async () => {
      const { wrapper } = await mountRolesModal();
      const item = firstUnselected(wrapper, "townsfolk");
      await item.trigger("click");
      expect(isSelected(item)).toBe(true);
      expect(counts(wrapper).townsfolk).toBe("6 / 5");
      await item.trigger("click");
      expect(isSelected(item)).toBe(false);
      expect(counts(wrapper).townsfolk).toBe("5 / 5");
    });

    it("warns when a character that changes the setup is selected", async () => {
      const { wrapper } = await mountRolesModal();
      await setSelected(wrapper, "Baron", false);
      await setSelected(wrapper, "Drunk", false);
      expect(wrapper.find(".warning").exists()).toBe(false);
      await setSelected(wrapper, "Baron", true);
      expect(wrapper.find(".warning").text()).toMatch(/modify the game setup/);
    });

    it("marks characters that change the setup", async () => {
      const { wrapper } = await mountRolesModal();
      expect(
        icon(role(wrapper, "Baron"), "triangle-exclamation").exists(),
      ).toBe(true);
      expect(icon(role(wrapper, "Imp"), "triangle-exclamation").exists()).toBe(
        false,
      );
    });

    it("reshuffles the selection to match the setup again", async () => {
      const { wrapper } = await mountRolesModal();
      await deselectAll(wrapper);
      await wrapper.findAll(".button-group .button").at(1).trigger("click");
      expect(counts(wrapper)).toEqual({
        townsfolk: "5 / 5",
        outsider: "0 / 0",
        minion: "1 / 1",
        demon: "1 / 1",
      });
    });

    it("leaves the script's characters unchanged", async () => {
      const { wrapper, store } = await mountRolesModal();
      const before = structuredClone([...store.state.roles.values()]);
      await firstUnselected(wrapper, "townsfolk").trigger("click");
      expect([...store.state.roles.values()]).toEqual(before);
    });

    it("picks a new selection when the script changes", async () => {
      const { wrapper, store } = await mountRolesModal();
      store.commit("setEdition", { id: "bmr" });
      await wrapper.vm.$nextTick();
      expect(role(wrapper, "Washerwoman")).toBeUndefined();
      expect(role(wrapper, "Grandmother")).toBeDefined();
      expect(counts(wrapper).townsfolk).toBe("5 / 5");
    });
  });

  describe("duplicate characters", () => {
    const allowDuplicates = async (wrapper) => {
      await wrapper.find("input[name='allow-multiple']").setChecked(true);
    };

    it("are off until allowed", async () => {
      const { wrapper } = await mountRolesModal();
      expect(wrapper.find(".buttons").exists()).toBe(false);
      await allowDuplicates(wrapper);
      expect(wrapper.find(".multiple").classes()).toContain("checked");
      expect(wrapper.find(".buttons").exists()).toBe(true);
    });

    it("can be added and removed once allowed", async () => {
      const { wrapper } = await mountRolesModal();
      await allowDuplicates(wrapper);
      const imp = role(wrapper, "Imp");
      await icon(imp, "circle-plus").trigger("click");
      expect(imp.find(".buttons span").text()).toBe("x2");
      expect(counts(wrapper).demon).toBe("2 / 1");
      await icon(imp, "circle-minus").trigger("click");
      expect(imp.find(".buttons span").text()).toBe("");
      expect(imp.classes()).toContain("selected");
    });
  });

  describe("assigning characters", () => {
    const roleNames = (store) =>
      store.state.players.players.map((player) => player.role.name);

    it("gives each player one of the selected characters and closes", async () => {
      const { wrapper, store, mutations } = await mountRolesModal();
      const picks = selected(wrapper);
      await assignButton(wrapper).trigger("click");
      expect([...roleNames(store)].sort()).toEqual([...picks].sort());
      expect(mutations.map(({ type }) => type)).toEqual([
        ...picks.map(() => "players/update"),
        "toggleModal",
      ]);
      expect(mutations.at(-1).payload).toBe("roles");
    });

    it("gives players the script's own characters", async () => {
      const { wrapper, store } = await mountRolesModal();
      await assignButton(wrapper).trigger("click");
      store.state.players.players.forEach(({ role }) =>
        expect(role).toBe(store.state.roles.get(role.id)),
      );
    });

    it("leaves travelers' characters alone", async () => {
      const { wrapper, store } = await mountRolesModal({
        players: 8,
        setup: asTraveler(3),
      });
      const picks = selected(wrapper);
      await assignButton(wrapper).trigger("click");
      expect(store.state.players.players[3].role.name).toBe("Beggar");
      expect(
        roleNames(store)
          .filter((name) => name !== "Beggar")
          .sort(),
      ).toEqual([...picks].sort());
    });

    it("leaves some players without a character when fewer are selected", async () => {
      const { wrapper, store } = await mountRolesModal();
      await setSelected(wrapper, selected(wrapper)[0], false);
      await assignButton(wrapper).trigger("click");
      expect(roleNames(store).filter(Boolean)).toHaveLength(6);
    });

    it("can't assign more characters than there are players", async () => {
      const { wrapper, mutations } = await mountRolesModal();
      await firstUnselected(wrapper, "townsfolk").trigger("click");
      expect(assignButton(wrapper).classes()).toContain("disabled");
      await assignButton(wrapper).trigger("click");
      expect(mutations).toEqual([]);
    });

    it("can't assign when nothing is selected", async () => {
      const { wrapper, mutations } = await mountRolesModal();
      await deselectAll(wrapper);
      expect(assignButton(wrapper).classes()).toContain("disabled");
      await assignButton(wrapper).trigger("click");
      expect(mutations).toEqual([]);
    });
  });
});
