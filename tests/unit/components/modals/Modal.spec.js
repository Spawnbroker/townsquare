import { describe, expect, it } from "vitest";
import { mountComponent } from "../../helpers/mount";
import Modal from "../../../../src/components/modals/Modal.vue";

const mountModal = () =>
  mountComponent(Modal, { slots: { default: "<p>Modal content</p>" } }).wrapper;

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

  it.each([
    ["the character picker", ""],
    ["Choose & Assign", "roles"],
    ["the reference sheet", "characters"],
    ["the night order", "night-reference"],
    ["the fabled", "tokens"],
    ["the reminders", "reminders"],
  ])("scrolls content taller than the window, in %s", (name, dialog) => {
    const parent = document.createElement("div");
    parent.className = dialog;
    document.body.appendChild(parent);
    const { wrapper } = mountComponent(Modal, {
      attachTo: parent.appendChild(document.createElement("div")),
      slots: { default: "<p>Modal content</p>" },
    });
    expect(getComputedStyle(wrapper.find(".modal").element).overflowY).toBe(
      "auto",
    );
    parent.remove();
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
