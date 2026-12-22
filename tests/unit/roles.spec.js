import { existsSync } from "fs";
import { resolve } from "path";
import { describe, expect, it } from "vitest";
import rolesJSON from "../../src/roles.json";

const iconPath = (name) => resolve(`src/assets/icons/${name}.png`);

describe("roles.json", () => {
  it("has a unique id for every character", () => {
    const ids = rolesJSON.map(({ id }) => id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("has its own icon for every character", () => {
    const missing = rolesJSON
      .map(({ id }) => id)
      .filter((id) => !existsSync(iconPath(id)));
    expect(missing).toEqual([]);
  });

  it("uses the current wording of reworked characters", () => {
    const ability = (id) => rolesJSON.find((role) => role.id === id).ability;
    expect(ability("riot")).toMatch(/^On day 3, Minions become Riot/);
    expect(ability("balloonist")).toMatch(
      /a player of a different character type than last night/,
    );
    expect(ability("snitch")).toBe("Each Minion gets 3 bluffs.");
    expect(ability("king")).toMatch(
      /if the dead equal or outnumber the living/,
    );
  });

  it("words abilities the way the official characters do", () => {
    const abilities = rolesJSON.map(({ ability }) => ability).join("\n");
    expect(abilities).not.toMatch(/neighbour/);
    expect(abilities).not.toMatch(/[\u2018\u2019\u2212]/);
    expect(rolesJSON.find(({ id }) => id === "fool").ability).toBe(
      "The 1st time you die, you don't.",
    );
  });

  it("offers each reminder token of a character once", () => {
    const repeated = rolesJSON
      .filter(({ reminders, remindersGlobal = [] }) => {
        const all = [...reminders, ...remindersGlobal];
        return new Set(all).size !== all.length;
      })
      .map(({ id }) => id);
    expect(repeated).toEqual([]);
  });

  it("names reminder tokens the way the official characters do", () => {
    const tokens = (id) => {
      const { reminders, remindersGlobal = [] } = rolesJSON.find(
        (role) => role.id === id,
      );
      return [...reminders, ...remindersGlobal];
    };
    expect(tokens("monk")).toEqual(["Safe"]);
    expect(tokens("philosopher")).toEqual(["Drunk", "Is The Philosopher"]);
    expect(tokens("riot")).toEqual(["Day 1", "Day 2", "Day 3"]);
  });

  it("puts reworked characters on their current team and setup", () => {
    const role = (id) => rolesJSON.find((r) => r.id === id);
    expect(role("acrobat").team).toBe("townsfolk");
    expect(role("riot").setup).toBe(false);
  });

  it.each(["firstNight", "otherNight"])(
    "gives a %s reminder to exactly the characters that wake then",
    (night) => {
      const mismatched = rolesJSON
        .filter((role) => !role[night] !== !role[`${night}Reminder`])
        .map(({ id }) => id);
      expect(mismatched).toEqual([]);
    },
  );

  it("writes night reminders as plain text, without the official markup", () => {
    const reminders = rolesJSON
      .flatMap((role) => [role.firstNightReminder, role.otherNightReminder])
      .join("\n");
    expect(reminders).not.toMatch(/:reminder:|\*/);
    expect(reminders).not.toMatch(/[\u2018\u2019]/);
    const monk = rolesJSON.find(({ id }) => id === "monk");
    expect(monk.otherNightReminder).toBe(
      "The Monk chooses a player. Place the reminder token.",
    );
  });

  it("wakes characters in the official night order", () => {
    const order = (night) =>
      rolesJSON
        .filter((role) => role[night])
        .sort((a, b) => a[night] - b[night])
        .map(({ id }) => id);
    const after = (night, id) => order(night)[order(night).indexOf(id) + 1];
    expect(after("otherNight", "gambler")).toBe("acrobat");
    expect(after("otherNight", "grandmother")).toBe("ravenkeeper");
    expect(after("firstNight", "poppygrower")).toBe("yaggababble");
    expect(order("firstNight").slice(-2)).toEqual(["leviathan", "vizier"]);
  });

  it("wakes Riot at night, after the Mathematician", () => {
    const night = (id) => rolesJSON.find((role) => role.id === id).otherNight;
    expect(night("riot")).toBeGreaterThan(night("mathematician"));
  });

  it("wakes the Carousel characters in the official night order", () => {
    const order = (night) =>
      rolesJSON
        .filter((role) => role[night])
        .sort((a, b) => a[night] - b[night])
        .map(({ id }) => id);
    const before = (night, a, b) =>
      order(night).indexOf(a) < order(night).indexOf(b);
    expect(before("firstNight", "wraith", "apprentice")).toBe(true);
    expect(before("firstNight", "lleech", "xaan")).toBe(true);
    expect(before("firstNight", "xaan", "poisoner")).toBe(true);
    expect(before("firstNight", "seamstress", "steward")).toBe(true);
    expect(before("firstNight", "knight", "noble")).toBe(true);
    expect(before("otherNight", "vortox", "lordoftyphon")).toBe(true);
    expect(before("otherNight", "lordoftyphon", "vigormortis")).toBe(true);
    expect(before("otherNight", "spy", "highpriestess")).toBe(true);
    expect(before("otherNight", "highpriestess", "general")).toBe(true);
  });
});
