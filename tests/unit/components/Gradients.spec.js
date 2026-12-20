import { describe, expect, it } from "vitest";
import { mountComponent } from "../helpers/mount";
import Gradients from "../../../src/components/Gradients.vue";

// the browser reports colours as rgb(r,g,b)
const rgb = (hex) => {
  const digits = hex.slice(1);
  const full =
    digits.length === 3 ? [...digits].map((d) => d + d).join("") : digits;
  const [r, g, b] = full.match(/../g).map((pair) => parseInt(pair, 16));
  return `rgb(${r},${g},${b})`;
};

const gradient = (wrapper, id) => wrapper.find(`linearGradient#${id}`);

const stops = (wrapper, id) =>
  gradient(wrapper, id)
    .findAll("stop")
    .wrappers.map((stop) => [
      stop.attributes("offset"),
      stop.attributes("style").replace(/\s+/g, ""),
    ]);

describe("Gradients", () => {
  // Player, Vote and TownSquare fill shapes with url(#demon), url(#townsfolk) and url(#default)
  it("defines the gradients other components' styles refer to", () => {
    const { wrapper } = mountComponent(Gradients);
    expect(
      wrapper.findAll("linearGradient").wrappers.map((g) => g.attributes("id")),
    ).toEqual(["demon", "townsfolk", "default"]);
  });

  it.each([
    ["demon", "#ce0100"],
    ["townsfolk", "#1f65ff"],
    ["default", "#4E4E4E"],
  ])("fades %s from %s at the top to black at the bottom", (id, colour) => {
    const { wrapper } = mountComponent(Gradients);
    expect(gradient(wrapper, id).attributes()).toMatchObject({
      x1: "50%",
      y1: "100%",
      x2: "50%",
      y2: "0%",
    });
    expect(stops(wrapper, id)).toEqual([
      ["0%", `stop-color:${rgb("#000")};stop-opacity:1;`],
      ["100%", `stop-color:${rgb(colour)};stop-opacity:1;`],
    ]);
  });

  it("takes up no space on the page", () => {
    const { wrapper } = mountComponent(Gradients);
    wrapper.findAll("svg").wrappers.forEach((svg) => {
      expect(svg.attributes()).toMatchObject({ width: "0", height: "0" });
    });
  });
});
