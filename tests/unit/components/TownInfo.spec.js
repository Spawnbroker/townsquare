import { describe, expect, it } from "vitest";
import { mountComponent } from "../helpers/mount";
import TownInfo from "../../../src/components/TownInfo.vue";

const mountTownInfo = ({ players = 7, setup = () => {} } = {}) =>
  mountComponent(TownInfo, {
    setupStore: (store) => {
      for (let i = 0; i < players; i++) {
        store.commit("players/add", `Player ${i}`);
      }
      setup(store);
    },
  }).wrapper;

const update = (store, index, property, value) =>
  store.commit("players/update", {
    player: store.state.players.players[index],
    property,
    value,
  });

const asTravelers =
  (...seats) =>
  (store) =>
    seats.forEach((seat) =>
      update(store, seat, "role", { id: "beggar", team: "traveler" }),
    );

const iconFor = (wrapper, team) => wrapper.find(`.icon-stub.${team}`);

const count = (wrapper, team) =>
  iconFor(wrapper, team).element.parentElement.textContent.trim();

const customScript =
  (properties = {}) =>
  (store) =>
    store.commit("setEdition", {
      id: "custom",
      name: "My Script",
      author: "Sam",
      logo: "https://example.com/logo.png",
      ...properties,
    });

describe("TownInfo", () => {
  describe("script logo", () => {
    it("shows the edition's logo", () => {
      const logo = mountTownInfo().find(".edition");
      expect(logo.classes()).toContain("edition-tb");
      expect(logo.attributes("style")).toContain("editions/tb.png");
    });

    it("shows the generic logo for a custom script", () => {
      const logo = mountTownInfo({ setup: customScript() }).find(".edition");
      expect(logo.attributes("style")).toContain("editions/custom.png");
    });

    it("shows a custom script's own logo when custom images are allowed", () => {
      const logo = mountTownInfo({
        setup: (store) => {
          customScript()(store);
          store.commit("toggleImageOptIn", true);
        },
      }).find(".edition");
      expect(logo.attributes("style")).toContain(
        "https://example.com/logo.png",
      );
    });
  });

  describe("script name", () => {
    it("shows a custom script's name and author", () => {
      const wrapper = mountTownInfo({ setup: customScript() });
      expect(wrapper.find(".meta").text().replace(/\s+/g, " ")).toBe(
        "My Script by Sam",
      );
    });

    it("leaves out a missing author", () => {
      const wrapper = mountTownInfo({
        setup: customScript({ author: "" }),
      });
      expect(wrapper.find(".meta").text()).toBe("My Script");
    });

    it("isn't shown for an official edition", () => {
      expect(mountTownInfo().find(".meta").exists()).toBe(false);
    });
  });

  describe("player counts", () => {
    it("counts players, the living and the votes left", () => {
      const wrapper = mountTownInfo({
        setup: (store) => {
          update(store, 0, "isDead", true);
          update(store, 1, "isDead", true);
          update(store, 1, "isVoteless", true);
        },
      });
      expect(count(wrapper, "players")).toBe("7");
      expect(count(wrapper, "alive")).toBe("5");
      expect(count(wrapper, "votes")).toBe("6");
    });
  });

  describe("team breakdown", () => {
    it("asks for more players until there are five who aren't travelers", () => {
      const wrapper = mountTownInfo({ players: 6, setup: asTravelers(0, 1) });
      expect(wrapper.text()).toContain("Please add more players!");
      expect(iconFor(wrapper, "townsfolk").exists()).toBe(false);
    });

    it("shows the setup for the number of players", () => {
      const wrapper = mountTownInfo();
      expect(wrapper.text()).not.toContain("Please add more players!");
      expect(count(wrapper, "townsfolk")).toBe("5");
      expect(count(wrapper, "outsider")).toBe("0");
      expect(count(wrapper, "minion")).toBe("1");
      expect(count(wrapper, "demon")).toBe("1");
      expect(iconFor(wrapper, "minion").attributes("data-icon")).toBe("user");
    });

    it("uses a group icon for teams of more than one", () => {
      const wrapper = mountTownInfo({ players: 12 });
      expect(count(wrapper, "outsider")).toBe("2");
      expect(count(wrapper, "minion")).toBe("2");
      expect(iconFor(wrapper, "outsider").attributes("data-icon")).toBe(
        "user-friends",
      );
      expect(iconFor(wrapper, "demon").attributes("data-icon")).toBe("user");
    });

    it("counts travelers separately", () => {
      const wrapper = mountTownInfo({ players: 9, setup: asTravelers(0, 1) });
      expect(count(wrapper, "townsfolk")).toBe("5");
      expect(count(wrapper, "traveler")).toBe("2");
      expect(iconFor(wrapper, "traveler").attributes("data-icon")).toBe(
        "user-friends",
      );
    });

    it("counts players beyond the fifteenth as travelers, as only travelers can fill those seats", () => {
      const wrapper = mountTownInfo({ players: 18 });
      expect(count(wrapper, "townsfolk")).toBe("9");
      expect(count(wrapper, "outsider")).toBe("2");
      expect(count(wrapper, "minion")).toBe("3");
      expect(count(wrapper, "demon")).toBe("1");
      expect(count(wrapper, "traveler")).toBe("3");
    });

    it("leaves out travelers when there are none", () => {
      expect(iconFor(mountTownInfo(), "traveler").exists()).toBe(false);
    });

    it("shows when it is night", () => {
      const day = mountTownInfo();
      expect(day.text()).not.toContain("Night phase");
      const night = mountTownInfo({
        setup: (store) => store.commit("toggleNight", true),
      });
      expect(night.text()).toContain("Night phase");
    });
  });
});
