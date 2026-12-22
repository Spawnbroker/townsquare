import { describe, expect, it } from "vitest";
import { toRaw } from "vue";
import { resetStore } from "../helpers/mount";
import rolesJSON from "../../../src/roles.json";
import editionsJSON from "../../../src/editions.json";
import fabledJSON from "../../../src/fabled.json";

const idsOf = (map) => [...map.keys()];

const teamsInOrder = (roles) => [
  ...new Set([...roles.values()].map(({ team }) => team)),
];

const travelersOutside = (inScript) =>
  rolesJSON
    .filter(({ team, id }) => team === "traveler" && !inScript(id))
    .map(({ id }) => id)
    .sort();

const custom = {
  id: "mycustom",
  name: "My Custom",
  ability: "Does things.",
  team: "outsider",
  reminders: ["Marked"],
  firstNight: -12,
  firstNightReminder: "Wake them.",
  otherNight: 30,
};

describe("store", () => {
  describe("at the start", () => {
    it("uses Trouble Brewing", () => {
      const { store } = resetStore();
      const tb = rolesJSON.filter(({ edition }) => edition === "tb");
      expect(store.state.edition.id).toBe("tb");
      expect(idsOf(store.state.roles).sort()).toEqual(
        tb.map(({ id }) => id).sort(),
      );
      expect(teamsInOrder(store.state.roles)).toEqual([
        "traveler",
        "townsfolk",
        "outsider",
        "minion",
        "demon",
      ]);
    });

    it("offers the travelers from other editions", () => {
      const { store } = resetStore();
      const tb = new Set(
        rolesJSON.filter(({ edition }) => edition === "tb").map(({ id }) => id),
      );
      expect(idsOf(store.state.otherTravelers).sort()).toEqual(
        travelersOutside((id) => tb.has(id)),
      );
    });

    it("knows every fabled character", () => {
      const { store } = resetStore();
      expect(idsOf(store.state.fabled)).toEqual(fabledJSON.map(({ id }) => id));
    });

    it("knows the jinxes between characters, by cleaned-up ids", () => {
      const { store } = resetStore();
      expect(
        store.state.jinxes.get("mathematician").get("chambermaid"),
      ).toMatch(/^The Chambermaid can detect if the Mathematician will wake/);
      expect(store.state.jinxes.get("heretic").has("pithag")).toBe(true);
      expect(store.state.jinxes.get("alchemist").get("boffin")).toMatch(
        /^If the Alchemist has the Boffin ability/,
      );
      expect(store.state.jinxes.get("summoner").has("kazali")).toBe(true);
    });

    it("starts in the day, showing the town square, with everything closed", () => {
      const { store } = resetStore();
      expect(store.state.grimoire).toEqual({
        isNight: false,
        isNightOrder: true,
        isPublic: true,
        isMenuOpen: false,
        isStatic: false,
        isMuted: false,
        isImageOptIn: false,
        zoom: 0,
        background: "",
      });
      expect(Object.values(store.state.modals)).not.toContain(true);
    });

    it("looks up characters from every edition by id", () => {
      const { store } = resetStore();
      expect(store.getters.rolesJSONbyId.get("vortox").name).toBe("Vortox");
      expect(store.getters.rolesJSONbyId.size).toBe(rolesJSON.length);
    });
  });

  describe("grimoire settings", () => {
    it.each([
      ["setZoom", "zoom", 2.5],
      ["setBackground", "background", "https://example.com/bg.jpg"],
    ])("%s sets %s", (mutation, key, value) => {
      const { store } = resetStore();
      store.commit(mutation, value);
      expect(store.state.grimoire[key]).toBe(value);
    });

    it.each([
      ["toggleMuted", "isMuted"],
      ["toggleMenu", "isMenuOpen"],
      ["toggleNightOrder", "isNightOrder"],
      ["toggleStatic", "isStatic"],
      ["toggleNight", "isNight"],
      ["toggleGrimoire", "isPublic"],
      ["toggleImageOptIn", "isImageOptIn"],
    ])("%s flips %s, or sets it to a given value", (mutation, key) => {
      const { store } = resetStore();
      const start = store.state.grimoire[key];
      store.commit(mutation);
      expect(store.state.grimoire[key]).toBe(!start);
      store.commit(mutation);
      expect(store.state.grimoire[key]).toBe(start);
      store.commit(mutation, true);
      store.commit(mutation, true);
      expect(store.state.grimoire[key]).toBe(true);
      store.commit(mutation, false);
      expect(store.state.grimoire[key]).toBe(false);
    });
  });

  describe("toggleModal", () => {
    const open = (store) =>
      Object.entries(store.state.modals)
        .filter(([, isOpen]) => isOpen)
        .map(([name]) => name);

    it("opens a dialog and closes any other", () => {
      const { store } = resetStore();
      store.commit("toggleModal", "reference");
      expect(open(store)).toEqual(["reference"]);
      store.commit("toggleModal", "nightOrder");
      expect(open(store)).toEqual(["nightOrder"]);
    });

    it("closes the dialog when toggled again", () => {
      const { store } = resetStore();
      store.commit("toggleModal", "roles");
      store.commit("toggleModal", "roles");
      expect(open(store)).toEqual([]);
    });

    it("closes every dialog without a name", () => {
      const { store } = resetStore();
      store.commit("toggleModal", "fabled");
      store.commit("toggleModal");
      expect(open(store)).toEqual([]);
    });
  });

  describe("setEdition", () => {
    it("switches to an official edition, its characters and the travelers outside it", () => {
      const { store } = resetStore();
      store.commit("setEdition", { id: "bmr" });
      const bmr = new Set(
        rolesJSON
          .filter(({ edition }) => edition === "bmr")
          .map(({ id }) => id),
      );
      expect(store.state.edition.name).toBe("Bad Moon Rising");
      expect(idsOf(store.state.roles).sort()).toEqual([...bmr].sort());
      expect(idsOf(store.state.otherTravelers).sort()).toEqual(
        travelersOutside((id) => bmr.has(id)),
      );
    });

    it("takes the characters an edition lists from other editions", () => {
      const { store } = resetStore();
      store.commit("setEdition", { id: "luf" });
      const luf = editionsJSON.find(({ id }) => id === "luf");
      expect(idsOf(store.state.roles).sort()).toEqual(
        expect.arrayContaining([...luf.roles].sort()),
      );
    });

    it("keeps a custom edition as given, with the current characters", () => {
      const { store } = resetStore();
      store.commit("setCustomRoles", [{ id: "imp" }, { id: "chef" }]);
      store.commit("setEdition", { id: "custom", name: "Mine", author: "Sam" });
      expect(store.state.edition).toEqual({
        id: "custom",
        name: "Mine",
        author: "Sam",
      });
      expect(idsOf(store.state.roles).sort()).toEqual(["chef", "imp"]);
    });

    it("closes the edition picker", () => {
      const { store } = resetStore((store) =>
        store.commit("toggleModal", "edition"),
      );
      store.commit("setEdition", { id: "snv" });
      expect(store.state.modals.edition).toBe(false);
    });
  });

  describe("setCustomRoles", () => {
    it("uses the official definition of known characters, from any edition", () => {
      const { store } = resetStore();
      store.commit("setCustomRoles", [{ id: "imp" }, { id: "vortox" }]);
      expect(toRaw(store.state.roles.get("vortox"))).toBe(
        store.getters.rolesJSONbyId.get("vortox"),
      );
      expect(store.state.roles.get("imp").name).toBe("Imp");
    });

    it("knows the characters released after the original editions by id", () => {
      const ids = [
        "steward",
        "knight",
        "shugenja",
        "highpriestess",
        "villageidiot",
        "alsaahir",
        "princess",
        "banshee",
        "hermit",
        "ogre",
        "plaguedoctor",
        "hatter",
        "zealot",
        "harpy",
        "wizard",
        "xaan",
        "wraith",
        "summoner",
        "vizier",
        "organgrinder",
        "boffin",
        "yaggababble",
        "ojo",
        "kazali",
        "lordoftyphon",
      ];
      const { store } = resetStore();
      store.commit(
        "setCustomRoles",
        ids.map((id) => ({ id })),
      );
      expect(idsOf(store.state.roles).sort()).toEqual([...ids].sort());
      expect(store.state.roles.get("knight")).toMatchObject({
        name: "Knight",
        team: "townsfolk",
        ability: "You start knowing 2 players that are not the Demon.",
      });
      expect(store.state.roles.get("lordoftyphon").team).toBe("demon");
      expect(
        [...store.state.roles.values()].some(({ isCustom }) => isCustom),
      ).toBe(false);
    });

    it("loads the Mezepheles for scripts that still call it the Mephit", () => {
      const { store } = resetStore();
      store.commit("setCustomRoles", [{ id: "mephit" }, { id: "Mephit" }]);
      expect(idsOf(store.state.roles)).toEqual(["mezepheles"]);
      expect(store.state.roles.get("mezepheles").name).toBe("Mezepheles");
    });

    it("cleans up ids written in other ways", () => {
      const { store } = resetStore();
      store.commit("setCustomRoles", [
        { id: "Fortune Teller" },
        { id: "scarlet_woman" },
      ]);
      expect(idsOf(store.state.roles).sort()).toEqual([
        "fortuneteller",
        "scarletwoman",
      ]);
    });

    it("completes custom characters with defaults", () => {
      const { store } = resetStore();
      store.commit("setCustomRoles", [{ ...custom }]);
      expect(store.state.roles.get("mycustom")).toEqual({
        id: "mycustom",
        name: "My Custom",
        image: "",
        ability: "Does things.",
        edition: "custom",
        firstNight: 12,
        firstNightReminder: "Wake them.",
        otherNight: 30,
        otherNightReminder: "",
        reminders: ["Marked"],
        remindersGlobal: [],
        setup: false,
        team: "outsider",
        isCustom: true,
        imageAlt: "outsider",
      });
    });

    it.each([
      ["townsfolk", "good"],
      ["outsider", "outsider"],
      ["minion", "minion"],
      ["demon", "evil"],
      ["traveler", "custom"],
    ])("gives a custom %s the generic %s icon", (team, icon) => {
      const { store } = resetStore();
      store.commit("setCustomRoles", [{ ...custom, team }]);
      expect(store.state.roles.get("mycustom").imageAlt).toBe(icon);
    });

    it("leaves out unknown characters without a name, ability or team", () => {
      const { store } = resetStore();
      store.commit("setCustomRoles", [
        { id: "imp" },
        { id: "nothing" },
        { id: "noname", ability: "x", team: "townsfolk" },
        { id: "noability", name: "x", team: "townsfolk" },
        { id: "noteam", name: "x", ability: "x", team: "" },
      ]);
      expect(idsOf(store.state.roles)).toEqual(["imp"]);
    });

    it("keeps custom characters already loaded when a script names them by id", () => {
      const { store } = resetStore();
      store.commit("setCustomRoles", [{ ...custom }]);
      store.commit("setCustomRoles", [{ id: "mycustom" }, { id: "imp" }]);
      expect(store.state.roles.get("mycustom").name).toBe("My Custom");
    });

    it("sorts the characters by team", () => {
      const { store } = resetStore();
      store.commit("setCustomRoles", [
        { id: "imp" },
        { id: "poisoner" },
        { id: "chef" },
        { id: "thief" },
        { id: "drunk" },
      ]);
      expect(idsOf(store.state.roles)).toEqual([
        "thief",
        "chef",
        "drunk",
        "poisoner",
        "imp",
      ]);
    });

    it("adds the script's fabled to the official ones, not to its characters", () => {
      const { store } = resetStore();
      store.commit("setCustomRoles", [
        { id: "imp" },
        { ...custom, id: "myfabled", team: "fabled" },
      ]);
      expect(store.state.roles.has("myfabled")).toBe(false);
      expect(store.state.fabled.get("myfabled")).toMatchObject({
        name: "My Custom",
        imageAlt: "fabled",
      });
      expect(store.state.fabled.size).toBe(fabledJSON.length + 1);
    });

    it("offers the travelers that aren't on the script", () => {
      const { store } = resetStore();
      store.commit("setCustomRoles", [{ id: "imp" }, { id: "thief" }]);
      expect(idsOf(store.state.otherTravelers).sort()).toEqual(
        travelersOutside((id) => id === "thief"),
      );
    });
  });

  describe("customRolesStripped", () => {
    it("lists official characters by id", () => {
      const { store } = resetStore((store) =>
        store.commit("setCustomRoles", [{ id: "imp" }, { id: "chef" }]),
      );
      expect(store.getters.customRolesStripped).toEqual([
        { id: "chef" },
        { id: "imp" },
      ]);
    });

    it("shrinks custom characters to their non-default details", () => {
      const { store } = resetStore((store) =>
        store.commit("setCustomRoles", [{ ...custom }]),
      );
      const [stripped] = store.getters.customRolesStripped;
      expect(Object.keys(stripped).every((key) => /^\d+$/.test(key))).toBe(
        true,
      );
      expect(Object.values(stripped).sort()).toEqual(
        expect.arrayContaining(["mycustom", "My Custom", "Does things."]),
      );
      expect(Object.values(stripped)).not.toContain("custom");
      expect(Object.values(stripped)).not.toContain("Wake them.");
    });

    it("ignores details it doesn't know when loading a shrunk character", () => {
      const { store } = resetStore((store) =>
        store.commit("setCustomRoles", [{ ...custom }]),
      );
      const [stripped] = store.getters.customRolesStripped;
      const { store: reloaded } = resetStore();
      reloaded.commit("setCustomRoles", [{ ...stripped, 99: "unknown" }]);
      expect(Object.values(reloaded.state.roles.get("mycustom"))).not.toContain(
        "unknown",
      );
    });

    it("can be loaded again as the same characters, without night reminders", () => {
      const { store } = resetStore((store) =>
        store.commit("setCustomRoles", [{ ...custom }, { id: "imp" }]),
      );
      const original = store.state.roles.get("mycustom");
      const stripped = store.getters.customRolesStripped;
      const { store: reloaded } = resetStore();
      reloaded.commit("setCustomRoles", stripped);
      expect(idsOf(reloaded.state.roles)).toEqual(["mycustom", "imp"]);
      expect(reloaded.state.roles.get("mycustom")).toEqual({
        ...original,
        firstNightReminder: "",
      });
    });
  });
});
