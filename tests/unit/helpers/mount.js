import { mount } from "@vue/test-utils";
import { h, toRaw } from "vue";
import { afterEach } from "vitest";
import store from "../../../src/store";

// Stands in for <font-awesome-icon>: listeners fall through to the <i>, like the real one passes them to its <svg>, and
// the icon's name goes in data-icon so tests can tell icons apart
const IconStub = {
  props: ["icon"],
  render() {
    const name = Array.isArray(this.icon) ? this.icon[1] : this.icon;
    return h("i", { class: "icon-stub", "data-icon": name });
  },
};

// The app's store is a single shared instance, so each mount resets it to a copy of its initial state.
const initialState = structuredClone(toRaw(store.state));

// Errors a mounted component hits (in an event handler, a watcher, a re-render) are held here instead of being logged,
// and rethrown when the component is unmounted, so the test that caused the error fails.
let errors = [];

// A component left mounted would re-render against the reset store, so it is unmounted after each test. Forgetting the
// component and its errors before unmounting means an error is reported once, not again by every later test.
let previous = null;
const destroyPrevious = () => {
  const wrapper = previous;
  const [error] = errors;
  previous = null;
  errors = [];
  wrapper?.unmount();
  if (error) throw error;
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
 * Mount a component into the page with the app's store, reset to its initial state, and <font-awesome-icon> stubbed.
 * @param component the component to mount
 * @param options @vue/test-utils mount options, except global; stubs are merged with the default ones, and
 *   setupStore(store) arranges store state before mounting without its mutations being recorded
 * @returns {{wrapper, store, mutations}} mutations lists every mutation committed from mounting on
 */
export const mountComponent = (
  component,
  { stubs = {}, setupStore = () => {}, ...options } = {},
) => {
  resetStore(setupStore);
  const wrapper = mount(component, {
    global: {
      plugins: [store],
      stubs: { "font-awesome-icon": IconStub, ...stubs },
      config: { errorHandler: (error) => errors.push(error) },
    },
    // jsdom only computes styles, which isVisible() reads, for elements in the document
    attachTo: document.body,
    ...options,
  });
  previous = wrapper;
  return { wrapper, store, mutations };
};
