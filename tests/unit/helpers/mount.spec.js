import { describe, expect, it } from "vitest";
import { mountComponent } from "./mount";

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

  it("destroys the previously mounted component", () => {
    const first = mountComponent(StoreReader).wrapper;
    mountComponent(StoreReader);
    expect(first.exists()).toBe(false);
  });

  it("clears localStorage written by earlier tests", () => {
    localStorage.setItem("muted", "1");
    mountComponent(StoreReader);
    expect(localStorage.getItem("muted")).toBeNull();
  });

  it("stubs font-awesome-icon and passes its clicks on", async () => {
    const IconUser = {
      template: `<font-awesome-icon icon="times" @click="$emit('clicked')" />`,
    };
    const { wrapper } = mountComponent(IconUser);
    await wrapper.find(".icon-stub").trigger("click");
    expect(wrapper.emitted("clicked")).toHaveLength(1);
  });

  it("merges extra stubs with the default ones", () => {
    const Child = { template: "<p>real child</p>" };
    const Parent = {
      components: { Child },
      template: `<div><Child /><font-awesome-icon icon="times" /></div>`,
    };
    const { wrapper } = mountComponent(Parent, {
      stubs: { Child: { template: "<p>stubbed child</p>" } },
    });
    expect(wrapper.text()).toContain("stubbed child");
    expect(wrapper.find(".icon-stub").exists()).toBe(true);
  });
});
