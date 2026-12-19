import { describe, expect, it } from "vitest";
import { mountComponent } from "../helpers/mount";
import Token from "../../../src/components/Token.vue";
import rolesJSON from "../../../src/roles.json";

const role = (id) => rolesJSON.find((r) => r.id === id);

const customRole = (properties) => ({
  id: "mycustom",
  imageAlt: "custom",
  ...properties,
});

const mountToken = (tokenRole, setupStore) =>
  mountComponent(Token, { propsData: { role: tokenRole }, setupStore }).wrapper;

describe("Token", () => {
  describe("an empty token", () => {
    it("shows no icon, name or ability", () => {
      const wrapper = mountComponent(Token).wrapper;
      expect(wrapper.find(".icon").exists()).toBe(false);
      expect(wrapper.find("textPath").text()).toBe("");
      expect(wrapper.find(".ability").exists()).toBe(false);
    });
  });

  describe("icon", () => {
    it("shows the role's icon", () => {
      const wrapper = mountToken(role("washerwoman"));
      expect(wrapper.find(".icon").attributes("style")).toContain(
        "icons/washerwoman.png",
      );
    });

    it("shows the fallback icon a custom role names", () => {
      const wrapper = mountToken({
        id: "mycustom",
        name: "My Custom",
        imageAlt: "good",
      });
      expect(wrapper.find(".icon").attributes("style")).toContain(
        "icons/good.png",
      );
    });

    it("shows a custom role's own image when custom images are allowed", () => {
      const wrapper = mountToken(
        {
          id: "mycustom",
          image: "https://example.com/c.png",
          imageAlt: "good",
        },
        (store) => store.commit("toggleImageOptIn", true),
      );
      expect(wrapper.find(".icon").attributes("style")).toContain(
        "https://example.com/c.png",
      );
    });

    it("ignores a custom role's own image unless custom images are allowed", () => {
      const wrapper = mountToken({
        id: "mycustom",
        image: "https://example.com/c.png",
        imageAlt: "good",
      });
      expect(wrapper.find(".icon").attributes("style")).toContain(
        "icons/good.png",
      );
    });
  });

  describe("name and ability", () => {
    it("shows the role's name, ability, team and edition", () => {
      const wrapper = mountToken(role("baron"));
      expect(wrapper.classes()).toContain("baron");
      expect(wrapper.find("textPath").text()).toBe("Baron");
      expect(wrapper.find(".ability").text()).toBe(role("baron").ability);
      expect(wrapper.find(".edition").classes()).toEqual(
        expect.arrayContaining(["edition-tb", "minion"]),
      );
    });

    it.each([
      ["baron", "110%"],
      ["fortuneteller", "90%"],
    ])("sizes the name of %s at %s", (id, size) => {
      const wrapper = mountToken(role(id));
      expect(wrapper.find("text").attributes("font-size")).toBe(size);
    });
  });

  describe("leaves", () => {
    const leaves = (wrapper) =>
      wrapper
        .findAll("span[class^='leaf']")
        .wrappers.map((leaf) => leaf.classes()[0]);

    it("shows a left leaf for the first night and a right leaf for other nights", () => {
      expect(leaves(mountToken(role("fortuneteller")))).toEqual(
        expect.arrayContaining(["leaf-left", "leaf-right"]),
      );
      expect(leaves(mountToken(role("monk")))).not.toContain("leaf-left");
      expect(leaves(mountToken(role("monk")))).toContain("leaf-right");
    });

    it("shows night leaves for a reminder text without a night order", () => {
      const wrapper = mountToken(
        customRole({
          firstNightReminder: "Wake them.",
          otherNightReminder: "Wake them again.",
        }),
      );
      expect(leaves(wrapper)).toEqual(
        expect.arrayContaining(["leaf-left", "leaf-right"]),
      );
    });

    it("shows one top leaf per reminder token, including global ones", () => {
      expect(leaves(mountToken(role("washerwoman")))).toContain("leaf-top2");
      expect(
        leaves(
          mountToken(
            customRole({ reminders: ["A"], remindersGlobal: ["B", "C"] }),
          ),
        ),
      ).toContain("leaf-top3");
    });

    it("shows an orange leaf for a role that changes the setup", () => {
      expect(leaves(mountToken(role("baron")))).toEqual(["leaf-orange"]);
    });

    it("shows no leaves for a role without any", () => {
      expect(leaves(mountToken(customRole({ name: "Plain" })))).toEqual([]);
    });
  });

  it("emits set-role when clicked", async () => {
    const wrapper = mountToken(role("baron"));
    await wrapper.trigger("click");
    expect(wrapper.emitted("set-role")).toHaveLength(1);
  });
});
