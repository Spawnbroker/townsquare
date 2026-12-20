import { mount } from "@vue/test-utils";
import { afterEach } from "vitest";
import store from "../../../src/store";

// Stands in for <font-awesome-icon>: passes its listeners on, like the real one, and puts the icon's name in
// data-icon so tests can tell icons apart
const IconStub = {
  props: ["icon"],
  render(h) {
    const name = Array.isArray(this.icon) ? this.icon[1] : this.icon;
    return h("i", {
      class: "icon-stub",
      attrs: { "data-icon": name },
      on: this.$listeners,
    });
  },
};

// The app's store is a single shared instance, so each mount resets it to a copy of its initial state.
const initialState = structuredClone(store.state);

// A component left mounted would re-render against the reset store, so it is destroyed after each test. Destroying
// it also rethrows any error the component hit (@vue/test-utils holds them until then), so the test that caused the
// error fails. Forgetting the component before destroying it means the error is reported once, not again by every
// later test.
let previous = null;
const destroyPrevious = () => {
  const wrapper = previous;
  previous = null;
  wrapper?.destroy();
};
afterEach(destroyPrevious);

let mutations = [];
store.subscribe(({ type, payload }) => mutations.push({ type, payload }));

/**
 * Reset the app's store to its initial state, for tests that use the store without mounting a component.
 * @param setupStore arranges store state without its mutations being recorded
 * @returns {{store, mutations}} mutations lists every mutation committed after the reset
 */
export const resetStore = (setupStore = () => {}) => {
  destroyPrevious();
  localStorage.clear();
  store.replaceState(structuredClone(initialState));
  setupStore(store);
  mutations = [];
  return { store, mutations };
};

/**
 * Mount a component with the app's store, reset to its initial state, and <font-awesome-icon> stubbed.
 * @param component the component to mount
 * @param options @vue/test-utils mount options; stubs are merged with the default ones, and setupStore(store)
 *   arranges store state before mounting without its mutations being recorded
 * @returns {{wrapper, store, mutations}} mutations lists every mutation committed from mounting on
 */
export const mountComponent = (
  component,
  { stubs = {}, setupStore = () => {}, ...options } = {},
) => {
  resetStore(setupStore);
  const wrapper = mount(component, {
    store,
    stubs: { "font-awesome-icon": IconStub, ...stubs },
    ...options,
  });
  previous = wrapper;
  return { wrapper, store, mutations };
};
