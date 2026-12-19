import { mount } from "@vue/test-utils";
import store from "../../../src/store";

// Stands in for <font-awesome-icon>
const IconStub = {
  props: ["icon"],
  render(h) {
    return h("i", {
      class: "icon-stub",
      on: { click: (event) => this.$emit("click", event) },
    });
  },
};

// The app's store is a single shared instance, so each mount resets it to a copy of its initial state.
const initialState = structuredClone(store.state);

let mutations = [];
store.subscribe(({ type, payload }) => mutations.push({ type, payload }));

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
  localStorage.clear();
  store.replaceState(structuredClone(initialState));
  setupStore(store);
  mutations = [];
  const wrapper = mount(component, {
    store,
    stubs: { "font-awesome-icon": IconStub, ...stubs },
    ...options,
  });
  return { wrapper, store, mutations };
};
