import { afterEach, describe, expect, it, vi } from "vitest";
import { mountComponent } from "../../helpers/mount";
import ReminderModal from "../../../../src/components/modals/ReminderModal.vue";

afterEach(() => {
  vi.restoreAllMocks();
});

const mountReminders = ({
  roles = [],
  playerIndex = 0,
  open = true,
  setup = () => {},
} = {}) =>
  mountComponent(ReminderModal, {
    propsData: { playerIndex },
    setupStore: (store) => {
      ["Alice", "Bob", "Carol"].forEach((name, index) => {
        store.commit("players/add", name);
        if (roles[index]) {
          store.commit("players/update", {
            player: store.state.players.players[index],
            property: "role",
            value:
              store.state.roles.get(roles[index]) ||
              store.state.otherTravelers.get(roles[index]),
          });
        }
      });
      if (open) store.commit("toggleModal", "reminder");
      setup(store);
    },
  });

const reminderNames = (wrapper) =>
  wrapper.findAll("li.reminder .text").wrappers.map((text) => text.text());

const reminder = (wrapper, name) =>
  wrapper
    .findAll("li.reminder")
    .wrappers.find((li) => li.find(".text").text() === name);

const ALWAYS = ["Is The Drunk", "Good", "Evil", "Custom note"];

describe("ReminderModal", () => {
  describe("visibility", () => {
    it("is hidden until opened", () => {
      const { wrapper } = mountReminders({ open: false });
      expect(wrapper.find("ul.reminders").exists()).toBe(false);
    });

    it("is hidden when the player doesn't exist", () => {
      const { wrapper } = mountReminders({ playerIndex: 5 });
      expect(wrapper.find("ul.reminders").exists()).toBe(false);
    });

    it("closes from the dialog's close button", async () => {
      const { wrapper, mutations } = mountReminders();
      await wrapper
        .find('.icon-stub[data-icon="times-circle"]')
        .trigger("click");
      expect(mutations).toEqual([{ type: "toggleModal", payload: "reminder" }]);
    });
  });

  describe("reminders offered", () => {
    it("always offers the script's global reminders, Good, Evil and a custom note", () => {
      const { wrapper } = mountReminders();
      expect(reminderNames(wrapper)).toEqual(ALWAYS);
    });

    it("offers the reminders of characters in play, in script order", () => {
      const { wrapper } = mountReminders({
        roles: ["imp", "washerwoman", "poisoner"],
      });
      expect(reminderNames(wrapper)).toEqual([
        "Townsfolk",
        "Wrong",
        "Is The Drunk",
        "Poisoned",
        "Dead",
        "Good",
        "Evil",
        "Custom note",
      ]);
    });

    it("offers a character's reminders once, however many play it", () => {
      const { wrapper } = mountReminders({
        roles: ["poisoner", "poisoner"],
        setup: (store) =>
          store.commit("players/setBluff", {
            index: 0,
            role: store.state.roles.get("poisoner"),
          }),
      });
      expect(reminderNames(wrapper)).toEqual([
        "Is The Drunk",
        "Poisoned",
        "Good",
        "Evil",
        "Custom note",
      ]);
    });

    it("offers the reminders of bluffs", () => {
      const { wrapper } = mountReminders({
        setup: (store) =>
          store.commit("players/setBluff", {
            index: 0,
            role: store.state.roles.get("fortuneteller"),
          }),
      });
      expect(reminderNames(wrapper)).toEqual(["Red Herring", ...ALWAYS]);
    });

    it("offers the reminders of fabled in play", () => {
      const { wrapper } = mountReminders({
        setup: (store) =>
          store.commit("players/setFabled", {
            fabled: [store.state.fabled.get("angel")],
          }),
      });
      expect(reminderNames(wrapper)).toEqual([
        "Is The Drunk",
        "Protect",
        "Something Bad",
        "Good",
        "Evil",
        "Custom note",
      ]);
    });

    it("offers the reminders of travelers from other editions once someone plays one", () => {
      const without = mountReminders().wrapper;
      expect(reminderNames(without)).not.toContain("Nominate Good");
      const { wrapper } = mountReminders({ roles: ["bishop"] });
      expect(reminderNames(wrapper)).toEqual([
        "Is The Drunk",
        "Nominate Good",
        "Nominate Evil",
        "Good",
        "Evil",
        "Custom note",
      ]);
    });

    it("follows the script", () => {
      const { wrapper } = mountReminders({
        setup: (store) => {
          store.commit("setCustomRoles", [{ id: "sailor" }, { id: "imp" }]);
          store.commit("setEdition", { id: "custom", name: "Mine" });
        },
      });
      expect(reminderNames(wrapper)).toEqual(["Good", "Evil", "Custom note"]);
    });
  });

  describe("icons", () => {
    it("shows the icon of the reminder's character", () => {
      const { wrapper } = mountReminders({ roles: ["poisoner"] });
      expect(
        reminder(wrapper, "Poisoned").find(".icon").attributes("style"),
      ).toContain("icons/poisoner.png");
      expect(
        reminder(wrapper, "Evil").find(".icon").attributes("style"),
      ).toContain("icons/evil.png");
      expect(
        reminder(wrapper, "Custom note").find(".icon").attributes("style"),
      ).toContain("icons/custom.png");
    });

    it("shows a custom character's own image when custom images are allowed", () => {
      const custom = {
        id: "mycustom",
        name: "My Custom",
        ability: "Does things.",
        team: "townsfolk",
        reminders: ["Marked"],
        image: "https://example.com/c.png",
      };
      const setup = (allowImages) => (store) => {
        store.commit("setCustomRoles", [custom]);
        store.commit("setEdition", { id: "custom", name: "Mine" });
        store.commit("players/setBluff", {
          index: 0,
          role: store.state.roles.get("mycustom"),
        });
        if (allowImages) store.commit("toggleImageOptIn", true);
      };
      const allowed = mountReminders({ setup: setup(true) }).wrapper;
      expect(
        reminder(allowed, "Marked").find(".icon").attributes("style"),
      ).toContain("https://example.com/c.png");
      const notAllowed = mountReminders({ setup: setup(false) }).wrapper;
      expect(
        reminder(notAllowed, "Marked").find(".icon").attributes("style"),
      ).toContain("icons/good.png");
    });
  });

  describe("adding a reminder", () => {
    it("adds the reminder to the chosen player and closes", async () => {
      const { wrapper, store, mutations } = mountReminders({
        roles: ["poisoner"],
        playerIndex: 1,
      });
      await reminder(wrapper, "Poisoned").trigger("click");
      expect(store.state.players.players[1].reminders).toEqual([
        {
          role: "poisoner",
          name: "Poisoned",
          image: undefined,
          imageAlt: undefined,
        },
      ]);
      expect(store.state.players.players[0].reminders).toEqual([]);
      expect(mutations.map(({ type }) => type)).toEqual([
        "players/update",
        "toggleModal",
      ]);
      expect(wrapper.find("ul.reminders").exists()).toBe(false);
    });

    it("keeps the player's existing reminders", async () => {
      const { wrapper, store } = mountReminders({
        setup: (store) =>
          store.commit("players/update", {
            player: store.state.players.players[0],
            property: "reminders",
            value: [{ role: "good", name: "Good" }],
          }),
      });
      await reminder(wrapper, "Evil").trigger("click");
      expect(store.state.players.players[0].reminders).toEqual([
        { role: "good", name: "Good" },
        { role: "evil", name: "Evil" },
      ]);
    });

    it("asks for the text of a custom note", async () => {
      vi.spyOn(window, "prompt").mockReturnValue("Voted twice");
      const { wrapper, store } = mountReminders();
      await reminder(wrapper, "Custom note").trigger("click");
      expect(window.prompt).toHaveBeenCalledWith("Add a custom reminder note");
      expect(store.state.players.players[0].reminders).toEqual([
        { role: "custom", name: "Voted twice" },
      ]);
      expect(wrapper.find("ul.reminders").exists()).toBe(false);
    });

    it("adds nothing and stays open when the custom note is cancelled or empty", async () => {
      for (const answer of [null, ""]) {
        vi.spyOn(window, "prompt").mockReturnValue(answer);
        const { wrapper, mutations } = mountReminders();
        await reminder(wrapper, "Custom note").trigger("click");
        expect(mutations).toEqual([]);
        expect(wrapper.find("ul.reminders").exists()).toBe(true);
      }
    });
  });
});
