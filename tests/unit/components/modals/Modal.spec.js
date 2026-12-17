import { describe, expect, it } from "vitest";
import { mount } from "@vue/test-utils";
import Modal from "../../../../src/components/modals/Modal.vue";

// Stands in for <font-awesome-icon> and passes its clicks on, like the real component does.
const IconStub = {
  props: ["icon"],
  render(h) {
    return h("i", {
      class: "icon-stub",
      on: { click: (event) => this.$emit("click", event) },
    });
  },
};

const mountModal = () =>
  mount(Modal, {
    slots: { default: "<p>Modal content</p>" },
    stubs: { "font-awesome-icon": IconStub },
  });

describe("Modal", () => {
  it("renders its slot content", () => {
    expect(mountModal().text()).toContain("Modal content");
  });

  it("emits close when the backdrop is clicked", async () => {
    const wrapper = mountModal();
    await wrapper.find(".modal-backdrop").trigger("click");
    expect(wrapper.emitted("close")).toHaveLength(1);
  });

  it("does not close when the dialog itself is clicked", async () => {
    const wrapper = mountModal();
    await wrapper.find(".modal").trigger("click");
    expect(wrapper.emitted("close")).toBeUndefined();
  });

  it("emits close when the close icon is clicked", async () => {
    const wrapper = mountModal();
    await wrapper.findAll(".icon-stub").at(1).trigger("click");
    expect(wrapper.emitted("close")).toHaveLength(1);
  });

  it("toggles the maximized layout", async () => {
    const wrapper = mountModal();
    const maximize = wrapper.findAll(".icon-stub").at(0);
    await maximize.trigger("click");
    expect(wrapper.find(".modal").classes()).toContain("maximized");
    await maximize.trigger("click");
    expect(wrapper.find(".modal").classes()).not.toContain("maximized");
  });
});
