import { describe, expect, it } from "vitest";
import { mountComponent } from "../../helpers/mount";
import NightOrderModal from "../../../../src/components/modals/NightOrderModal.vue";

const mountNightOrder = ({ players = 5, open = true, setup = () => {} } = {}) =>
  mountComponent(NightOrderModal, {
    setupStore: (store) => {
      for (let i = 0; i < players; i++) {
        store.commit("players/add", `Player ${i}`);
      }
      if (open) store.commit("toggleModal", "nightOrder");
      setup(store);
    },
  }).wrapper;

const assign = (store, index, roleId, more = {}) => {
  const player = store.state.players.players[index];
  store.commit("players/update", {
    player,
    property: "role",
    value: store.state.roles.get(roleId),
  });
  Object.entries(more).forEach(([property, value]) =>
    store.commit("players/update", { player, property, value }),
  );
};

const heading = (wrapper) => wrapper.find("h3").text().replace(/\s+/g, " ");

const rows = (wrapper, night) =>
  wrapper.findAll(`ul.${night} li:not(.headline)`).wrappers;

const roleName = (row) =>
  row.find(".name").element.childNodes[0].textContent.trim();

const names = (wrapper, night) => rows(wrapper, night).map(roleName);

const row = (wrapper, night, name) =>
  rows(wrapper, night).find((r) => roleName(r) === name);

const playersShown = (r) =>
  r.findAll(".player small").wrappers.map((small) => small.text());

const FIRST_NIGHT = [
  "Poisoner",
  "Washerwoman",
  "Librarian",
  "Investigator",
  "Chef",
  "Empath",
  "Fortune Teller",
  "Butler",
  "Spy",
];

const OTHER_NIGHTS = [
  "Poisoner",
  "Monk",
  "Scarlet Woman",
  "Imp",
  "Ravenkeeper",
  "Empath",
  "Fortune Teller",
  "Undertaker",
  "Butler",
  "Spy",
];

describe("NightOrderModal", () => {
  describe("visibility", () => {
    it("is hidden until opened", () => {
      const wrapper = mountNightOrder({ open: false });
      expect(wrapper.find(".night-reference").exists()).toBe(false);
    });

    it("closes from the dialog's close button", async () => {
      const { wrapper, mutations } = mountComponent(NightOrderModal, {
        setupStore: (store) => store.commit("toggleModal", "nightOrder"),
      });
      await wrapper
        .find('.icon-stub[data-icon="circle-xmark"]')
        .trigger("click");
      expect(mutations).toEqual([
        { type: "toggleModal", payload: "nightOrder" },
      ]);
    });

    it("switches to the character reference", async () => {
      const { wrapper, mutations } = mountComponent(NightOrderModal, {
        setupStore: (store) => store.commit("toggleModal", "nightOrder"),
      });
      await wrapper
        .find('.icon-stub[data-icon="address-card"]')
        .trigger("click");
      expect(mutations).toEqual([
        { type: "toggleModal", payload: "reference" },
      ]);
    });
  });

  describe("heading", () => {
    it("names the edition", () => {
      const wrapper = mountNightOrder();
      expect(heading(wrapper)).toBe("Night Order Trouble Brewing");
    });

    it("falls back to Custom Script for an unnamed script", () => {
      const wrapper = mountNightOrder({
        setup: (store) => store.commit("setEdition", { id: "custom" }),
      });
      expect(heading(wrapper)).toBe("Night Order Custom Script");
    });
  });

  describe("first night", () => {
    it("lists the script's characters that wake, in order", () => {
      expect(names(mountNightOrder(), "first")).toEqual(FIRST_NIGHT);
    });

    it("adds the minion and demon info from seven players", () => {
      expect(names(mountNightOrder({ players: 7 }), "first")).toEqual([
        "Minion info",
        "Demon info & bluffs",
        ...FIRST_NIGHT,
      ]);
    });

    it("names the minions and the demon in the info steps", () => {
      const wrapper = mountNightOrder({
        players: 7,
        setup: (store) => {
          assign(store, 0, "poisoner");
          assign(store, 1, "spy");
          assign(store, 2, "imp");
        },
      });
      expect(playersShown(row(wrapper, "first", "Minion info"))).toEqual([
        "Player 0,",
        "Player 1",
      ]);
      expect(
        playersShown(row(wrapper, "first", "Demon info & bluffs")),
      ).toEqual(["Player 2"]);
    });

    it("shows each step's reminder", () => {
      const wrapper = mountNightOrder();
      expect(row(wrapper, "first", "Poisoner").find(".reminder").text()).toBe(
        "The Poisoner chooses a player. Place the reminder token.",
      );
    });
  });

  describe("other nights", () => {
    it("lists the script's characters that wake, in order, without the info steps", () => {
      expect(names(mountNightOrder({ players: 7 }), "other")).toEqual(
        OTHER_NIGHTS,
      );
    });

    it("shows each step's reminder", () => {
      const wrapper = mountNightOrder();
      expect(row(wrapper, "other", "Imp").find(".reminder").text()).toMatch(
        /^The Imp chooses a player/,
      );
    });
  });

  describe("other scripts", () => {
    it("orders a custom script that mixes editions", () => {
      const wrapper = mountNightOrder({
        setup: (store) => {
          store.commit(
            "setCustomRoles",
            [
              "washerwoman",
              "dreamer",
              "poisoner",
              "sailor",
              "witch",
              "imp",
              "grandmother",
            ].map((id) => ({ id })),
          );
          store.commit("setEdition", { id: "custom", name: "Mixed" });
        },
      });
      expect(heading(wrapper)).toBe("Night Order Mixed");
      expect(names(wrapper, "first")).toEqual([
        "Sailor",
        "Poisoner",
        "Witch",
        "Washerwoman",
        "Grandmother",
        "Dreamer",
      ]);
      expect(names(wrapper, "other")).toEqual([
        "Sailor",
        "Poisoner",
        "Witch",
        "Imp",
        "Grandmother",
        "Dreamer",
      ]);
    });

    it("puts the Minion and Demon info where the official night sheet does", () => {
      const wrapper = mountNightOrder({
        players: 7,
        setup: (store) => {
          store.commit(
            "setCustomRoles",
            [
              "king",
              "snitch",
              "magician",
              "summoner",
              "lunatic",
              "poisoner",
              "wraith",
            ].map((id) => ({ id })),
          );
          store.commit("setEdition", { id: "custom", name: "Info" });
        },
      });
      expect(names(wrapper, "first")).toEqual([
        "Wraith",
        "Magician",
        "Minion info",
        "Snitch",
        "Lunatic",
        "Summoner",
        "Demon info & bluffs",
        "King",
        "Poisoner",
      ]);
    });

    it("follows a change of edition", async () => {
      const { wrapper, store } = mountComponent(NightOrderModal, {
        setupStore: (store) => store.commit("toggleModal", "nightOrder"),
      });
      store.commit("setEdition", { id: "bmr" });
      await wrapper.vm.$nextTick();
      expect(heading(wrapper)).toBe("Night Order Bad Moon Rising");
      expect(names(wrapper, "first")).toEqual([
        "Lunatic",
        "Sailor",
        "Courtier",
        "Godfather",
        "Devil's Advocate",
        "Pukka",
        "Grandmother",
        "Chambermaid",
      ]);
    });
  });

  describe("players in play", () => {
    it("shows who plays each character, marking the dead", () => {
      const wrapper = mountNightOrder({
        setup: (store) => {
          assign(store, 0, "empath", { isDead: true });
          assign(store, 3, "empath");
        },
      });
      const empath = row(wrapper, "other", "Empath");
      expect(playersShown(empath)).toEqual(["Player 0,", "Player 3"]);
      expect(empath.findAll(".player small").at(0).classes()).toContain("dead");
      expect(empath.findAll(".player small").at(1).classes()).not.toContain(
        "dead",
      );
    });

    it("leaves out travelers until someone plays one", () => {
      const without = mountNightOrder();
      expect(names(without, "first")).not.toContain("Thief");
      const withThief = mountNightOrder({
        setup: (store) => assign(store, 0, "thief"),
      });
      expect(names(withThief, "first")[0]).toBe("Thief");
      expect(names(withThief, "other")[0]).toBe("Thief");
      expect(names(withThief, "first")).not.toContain("Bureaucrat");
    });

    it("includes fabled in play that wake at night", () => {
      const wrapper = mountNightOrder({
        setup: (store) => {
          store.commit("players/setFabled", {
            fabled: [
              store.state.fabled.get("stormcatcher"),
              store.state.fabled.get("toymaker"),
            ],
          });
        },
      });
      expect(names(wrapper, "first")[0]).toBe("Storm Catcher");
      expect(names(wrapper, "first")).not.toContain("Toymaker");
      expect(names(wrapper, "other")[0]).toBe("Toymaker");
      expect(names(wrapper, "other")).not.toContain("Storm Catcher");
    });
  });

  describe("icons", () => {
    it("shows each character's icon, and a generic one for the info steps", () => {
      const wrapper = mountNightOrder({ players: 7 });
      expect(
        row(wrapper, "first", "Poisoner").find(".icon").attributes("style"),
      ).toContain("icons/poisoner.png");
      expect(
        row(wrapper, "first", "Minion info").find(".icon").attributes("style"),
      ).toContain("icons/evil.png");
    });

    it("shows a custom character's own image when custom images are allowed", () => {
      const custom = {
        id: "mycustom",
        name: "My Custom",
        ability: "Does things.",
        team: "townsfolk",
        firstNight: 40,
        otherNight: 40,
        image: "https://example.com/c.png",
      };
      const setup = (allowImages) => (store) => {
        store.commit("setCustomRoles", [custom]);
        store.commit("setEdition", { id: "custom", name: "Mine" });
        if (allowImages) store.commit("toggleImageOptIn", true);
      };
      const allowed = mountNightOrder({ setup: setup(true) });
      expect(
        row(allowed, "first", "My Custom").find(".icon").attributes("style"),
      ).toContain("https://example.com/c.png");
      const notAllowed = mountNightOrder({ setup: setup(false) });
      expect(
        row(notAllowed, "other", "My Custom").find(".icon").attributes("style"),
      ).toContain("icons/good.png");
    });
  });
});
