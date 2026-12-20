import { beforeAll, describe, expect, it, vi } from "vitest";
import { findIconDefinition } from "@fortawesome/fontawesome-svg-core";

const componentSources = import.meta.glob("../../src/**/*.vue", {
  query: "?raw",
  import: "default",
  eager: true,
});

const iconsUsed = () => {
  const icons = new Set();
  Object.values(componentSources).forEach((source) => {
    for (const [, value] of source.matchAll(/:?icon="([^"]*)"/g)) {
      const quoted = [...value.matchAll(/'([a-z0-9-]+)'/g)].map(
        ([, name]) => name,
      );
      const prefix = quoted.includes("fab") ? "fab" : "fas";
      const names = quoted.length
        ? quoted.filter((name) => name !== "fas" && name !== "fab")
        : [value];
      names.forEach((iconName) => icons.add(`${prefix} ${iconName}`));
    }
  });
  return [...icons].sort();
};

describe("main", () => {
  beforeAll(async () => {
    vi.spyOn(console, "error");
    document.body.innerHTML = '<div id="app"></div>';
    await import("../../src/main");
  });

  it("starts the app in the page's #app element", () => {
    const app = document.querySelector("#app");
    expect(app.querySelector(".intro")).not.toBeNull();
    expect(app.textContent).toContain("Welcome to the (unofficial)");
  });

  it("renders icons as SVGs", () => {
    const cog = document.querySelector('#app .intro svg[data-icon="cog"]');
    expect(cog).not.toBeNull();
  });

  it("starts without errors", () => {
    expect(console.error).not.toHaveBeenCalled();
  });

  it("finds the icons in the components", () => {
    const icons = iconsUsed();
    expect(icons).toContain("fas cog");
    expect(icons).toContain("fab github");
    expect(icons).toContain("fas volume-mute");
    expect(icons).toContain("fas volume-up");
  });

  it("registers every icon the components use", () => {
    const missing = iconsUsed().filter((icon) => {
      const [prefix, iconName] = icon.split(" ");
      return !findIconDefinition({ prefix, iconName });
    });
    expect(missing).toEqual([]);
  });
});
