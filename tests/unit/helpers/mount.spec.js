import { describe, expect, it, vi } from "vitest";
import { mountComponent, resetStore } from "./mount";

const StoreReader = {
  template: `<div>{{ $store.state.grimoire.isNight ? "night" : "day" }}</div>`,
};

describe("mountComponent", () => {
  it("mounts with the app's store", () => {
    const { wrapper } = mountComponent(StoreReader);
    expect(wrapper.text()).toBe("day");
  });

  it("records mutations committed after mounting", () => {
    const { store, mutations } = mountComponent(StoreReader);
    store.commit("toggleNight");
    expect(mutations).toEqual([{ type: "toggleNight", payload: undefined }]);
  });

  it("resets the store and the recorded mutations between mounts", () => {
    mountComponent(StoreReader).store.commit("toggleNight");
    const { wrapper, store, mutations } = mountComponent(StoreReader);
    expect(store.state.grimoire.isNight).toBe(false);
    expect(wrapper.text()).toBe("day");
    expect(mutations).toEqual([]);
  });

  it("arranges store state with setupStore without recording its mutations", () => {
    const { wrapper, mutations } = mountComponent(StoreReader, {
      setupStore: (store) => store.commit("toggleNight"),
    });
    expect(wrapper.text()).toBe("night");
    expect(mutations).toEqual([]);
  });

  it("unmounts the previously mounted component", () => {
    const first = mountComponent(StoreReader).wrapper;
    mountComponent(StoreReader);
    expect(first.exists()).toBe(false);
  });

  it("mounts into the page, so tests can check what is visible", () => {
    const Hidden = { template: `<div><p v-show="false">hidden</p></div>` };
    const { wrapper } = mountComponent(Hidden);
    expect(document.body.contains(wrapper.element)).toBe(true);
    expect(wrapper.find("p").isVisible()).toBe(false);
  });

  it("removes the previous component from the page", () => {
    const first = mountComponent(StoreReader).wrapper.element;
    mountComponent(StoreReader);
    expect(document.body.contains(first)).toBe(false);
  });

  it("lets tests start a live session without connecting", () => {
    const { store, mutations } = mountComponent(StoreReader);
    store.commit("session/setSessionId", "game");
    expect(store.state.session.sessionId).toBe("game");
    expect(mutations).toEqual([
      { type: "session/setSessionId", payload: "game" },
    ]);
  });

  it("clears localStorage written by earlier tests", () => {
    localStorage.setItem("muted", "1");
    mountComponent(StoreReader);
    expect(localStorage.getItem("muted")).toBeNull();
  });

  it.each(["click", "mousedown"])(
    "stubs font-awesome-icon and passes %s on",
    async (event) => {
      const IconUser = {
        template: `<font-awesome-icon icon="xmark" @${event}="$emit('used')" />`,
      };
      const { wrapper } = mountComponent(IconUser);
      await wrapper.find(".icon-stub").trigger(event);
      expect(wrapper.emitted("used")).toHaveLength(1);
    },
  );

  it.each([
    ["xmark", "xmark"],
    [["fas", "square-check"], "square-check"],
  ])("names the stubbed icon %j in data-icon", (iconProp, name) => {
    const IconUser = {
      data: () => ({ iconProp }),
      template: `<font-awesome-icon :icon="iconProp" />`,
    };
    const { wrapper } = mountComponent(IconUser);
    expect(wrapper.find(".icon-stub").attributes("data-icon")).toBe(name);
  });

  it("merges extra stubs with the default ones", () => {
    const Child = { template: "<p>real child</p>" };
    const Parent = {
      components: { Child },
      template: `<div><Child /><font-awesome-icon icon="xmark" /></div>`,
    };
    const { wrapper } = mountComponent(Parent, {
      stubs: { Child: { template: "<p>stubbed child</p>" } },
    });
    expect(wrapper.text()).toContain("stubbed child");
    expect(wrapper.find(".icon-stub").exists()).toBe(true);
  });
});

describe("resetStore", () => {
  it("resets the store and records mutations committed afterwards", () => {
    resetStore().store.commit("toggleNight");
    const { store, mutations } = resetStore();
    expect(store.state.grimoire.isNight).toBe(false);
    store.commit("toggleNight");
    expect(mutations).toEqual([{ type: "toggleNight", payload: undefined }]);
  });

  it("arranges store state without recording its mutations", () => {
    const { store, mutations } = resetStore((store) =>
      store.commit("toggleNight"),
    );
    expect(store.state.grimoire.isNight).toBe(true);
    expect(mutations).toEqual([]);
  });

  it("unmounts a mounted component", () => {
    const { wrapper } = mountComponent(StoreReader);
    resetStore();
    expect(wrapper.exists()).toBe(false);
  });
});

describe("cleaning up after each test", () => {
  const Broken = {
    template: `<button @click="fail">Fail</button>`,
    methods: {
      fail() {
        throw new Error("component error");
      },
    },
  };

  it("reports a component's error once, then mounts cleanly", async () => {
    vi.spyOn(console, "error");
    const { wrapper } = mountComponent(Broken);
    await wrapper.find("button").trigger("click");
    expect(console.error).not.toHaveBeenCalled();
    expect(() => resetStore()).toThrow("component error");
    expect(() => resetStore()).not.toThrow();
    expect(mountComponent(StoreReader).wrapper.text()).toBe("day");
    vi.restoreAllMocks();
  });

  // these two run in order: the first leaves a component mounted, the second checks it was unmounted in between
  let leftOver;

  it("leaves a component mounted at the end of a test", () => {
    leftOver = mountComponent(StoreReader).wrapper;
    expect(leftOver.exists()).toBe(true);
  });

  it("finds it unmounted in the next test", () => {
    expect(leftOver.exists()).toBe(false);
  });
});
