import { describe, expect, it } from "vitest";
import { editionUrl, iconUrl } from "../../src/images";
import rolesJSON from "../../src/roles.json";
import editionJSON from "../../src/editions.json";

describe("images", () => {
  describe("iconUrl", () => {
    it("finds the icon of a character", () => {
      expect(iconUrl("washerwoman")).toMatch(/washerwoman\.png$/);
    });

    it.each(["good", "outsider", "minion", "evil", "fabled", "custom"])(
      "finds the generic %s icon custom characters fall back to",
      (name) => {
        expect(iconUrl(name)).toMatch(new RegExp(`${name}\\.png$`));
      },
    );

    it("finds an icon for every character", () => {
      const missing = rolesJSON.filter(({ id }) => !iconUrl(id));
      expect(missing.map(({ id }) => id)).toEqual([]);
    });

    it("finds nothing for an unknown character", () => {
      expect(iconUrl("no-such-character")).toBeUndefined();
    });
  });

  describe("editionUrl", () => {
    it("finds the logo of every edition", () => {
      editionJSON.forEach(({ id }) =>
        expect(editionUrl(id)).toMatch(new RegExp(`${id}\\.png$`)),
      );
    });

    it("finds the logo for custom scripts", () => {
      expect(editionUrl("custom")).toMatch(/custom\.png$/);
    });

    it("finds nothing for an unknown edition", () => {
      expect(editionUrl("no-such-edition")).toBeUndefined();
    });
  });
});
