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

  it.each(["firstNight", "otherNight"])(
    "gives a %s reminder to every character that wakes then",
    (night) => {
      const silent = rolesJSON
        .filter((role) => role[night] && !role[`${night}Reminder`])
        .map(({ id }) => id);
      expect(silent).toEqual(night === "firstNight" ? ["magician"] : []);
    },
  );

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
