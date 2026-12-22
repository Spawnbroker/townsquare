import { describe, expect, it } from "vitest";
import { findIconDefinition } from "@fortawesome/fontawesome-svg-core";
import "../../src/icons";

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
  return [...icons].sort().map((icon) => icon.split(" "));
};

const classesStyled = () => {
  const classes = new Set();
  Object.values(componentSources).forEach((source) => {
    const style = source.slice(source.indexOf("<style"));
    for (const [, name] of style.matchAll(/\.fa-([a-z0-9-]+)/g)) {
      classes.add(name);
    }
  });
  return [...classes].sort();
};

describe("icons", () => {
  it("finds the icons in the components", () => {
    const names = iconsUsed().map(([, iconName]) => iconName);
    expect(names).toContain("gear");
    expect(names).toContain("github");
    expect(names).toContain("volume-xmark");
    expect(names).toContain("volume-high");
  });

  it("registers every icon the components use", () => {
    const missing = iconsUsed().filter(
      ([prefix, iconName]) => !findIconDefinition({ prefix, iconName }),
    );
    expect(missing).toEqual([]);
  });

  // Font Awesome names an icon's class after its current name, so an old name that still resolves gets a class the
  // styles don't expect
  it("uses the current name of every icon", () => {
    const renamed = iconsUsed()
      .map(([prefix, iconName]) => [
        iconName,
        findIconDefinition({ prefix, iconName })?.iconName,
      ])
      .filter(([iconName, current]) => current && current !== iconName);
    expect(renamed).toEqual([]);
  });

  it("styles only the classes of icons the components use", () => {
    expect(classesStyled()).toContain("triangle-exclamation");
    const names = iconsUsed().map(([, iconName]) => iconName);
    const unused = classesStyled().filter((name) => !names.includes(name));
    expect(unused).toEqual([]);
  });
});
