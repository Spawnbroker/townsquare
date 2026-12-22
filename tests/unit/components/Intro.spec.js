import { afterEach, describe, expect, it, vi } from "vitest";
import { mountComponent } from "../helpers/mount";
import Intro from "../../../src/components/Intro.vue";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  delete window.navigator.userLanguage;
});

const withLanguage = (language) =>
  vi.spyOn(window.navigator, "language", "get").mockReturnValue(language);

const text = (wrapper) => wrapper.text().replace(/\s+/g, " ");

describe("Intro", () => {
  it("welcomes the user and explains how to start", () => {
    const { wrapper } = mountComponent(Intro);
    expect(text(wrapper)).toContain(
      "Welcome to the (unofficial) Virtual Town Square and Grimoire for Blood on the Clocktower!",
    );
    expect(text(wrapper)).toContain(
      "Please add more players through the Menu on the top right or by pressing [A]. " +
        "You can also join a game session by pressing [J].",
    );
  });

  it("shows the logo from the site's static files", () => {
    const { wrapper } = mountComponent(Intro);
    expect(wrapper.find("img.logo").attributes("src")).toBe(
      "/static/apple-icon.png",
    );
  });

  it("finds the logo when the site is served from a sub-path", () => {
    vi.stubEnv("BASE_URL", "/townsquare/");
    const { wrapper } = mountComponent(Intro);
    expect(wrapper.find("img.logo").attributes("src")).toBe(
      "/townsquare/static/apple-icon.png",
    );
  });

  it("opens the menu from its Menu button", async () => {
    const { wrapper, mutations } = mountComponent(Intro);
    await wrapper.find(".button").trigger("click");
    expect(mutations.map(({ type }) => type)).toEqual(["toggleMenu"]);
  });

  it("links to the source code in a new tab", () => {
    const { wrapper } = mountComponent(Intro);
    const link = wrapper.find(".footer a");
    expect(link.text()).toBe("GitHub");
    expect(link.attributes()).toMatchObject({
      href: "https://github.com/Spawnbroker/townsquare",
      target: "_blank",
    });
  });

  it("says it isn't affiliated with The Pandemonium Institute", () => {
    const { wrapper } = mountComponent(Intro);
    expect(text(wrapper.find(".footer"))).toContain(
      'It is not affiliated with The Pandemonium Institute. "Blood on the Clocktower" is a trademark of ' +
        "Steven Medway and The Pandemonium Institute.",
    );
  });

  describe("the Chinese grimoire", () => {
    it("is offered to browsers set to Simplified Chinese", () => {
      withLanguage("zh-CN");
      const { wrapper } = mountComponent(Intro);
      const redirect = wrapper.find("a.redirect");
      expect(redirect.attributes("href")).toBe(
        "https://clocktower.gstonegames.com",
      );
      expect(redirect.text()).toBe("你想使用中文版魔典吗？");
    });

    it.each(["en-US", "zh-TW", "zh"])("isn't offered for %s", (language) => {
      withLanguage(language);
      const { wrapper } = mountComponent(Intro);
      expect(wrapper.find("a.redirect").exists()).toBe(false);
    });

    it("goes by the older userLanguage setting where a browser has it", () => {
      withLanguage("en-US");
      window.navigator.userLanguage = "zh-CN";
      const { wrapper } = mountComponent(Intro);
      expect(wrapper.find("a.redirect").exists()).toBe(true);
    });
  });
});
