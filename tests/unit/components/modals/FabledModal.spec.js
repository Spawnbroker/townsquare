import { describe, expect, it } from "vitest";
import { mountComponent } from "../../helpers/mount";
import FabledModal from "../../../../src/components/modals/FabledModal.vue";

const TokenStub = {
  props: ["role"],
  template: "<span class='token-stub'>{{ role.name }}</span>",
};

const mountFabledModal = ({ open = true, inPlay = [] } = {}) =>
  mountComponent(FabledModal, {
    stubs: { Token: TokenStub },
    setupStore: (store) => {
      inPlay.forEach((id) =>
        store.commit("players/setFabled", {
          fabled: store.state.fabled.get(id),
        }),
      );
      if (open) store.commit("toggleModal", "fabled");
    },
  });

const offered = (wrapper) =>
  wrapper.findAll(".tokens .token-stub").wrappers.map((t) => t.text());

const allFabledNames = (store) =>
  [...store.state.fabled.values()].map((role) => role.name);

describe("FabledModal", () => {
  it("is hidden until opened", () => {
    const { wrapper } = mountFabledModal({ open: false });
    expect(wrapper.find(".tokens").exists()).toBe(false);
  });

  it("offers every fabled character", () => {
    const { wrapper, store } = mountFabledModal();
    expect(wrapper.find("h3").text()).toBe(
      "Choose a fabled character to add to the game",
    );
    expect(offered(wrapper)).toEqual(allFabledNames(store));
  });

  it("leaves out fabled characters already in play", () => {
    const { wrapper, store } = mountFabledModal({
      inPlay: ["angel", "doomsayer"],
    });
    expect(offered(wrapper)).toEqual(
      allFabledNames(store).filter(
        (name) => name !== "Angel" && name !== "Doomsayer",
      ),
    );
  });

  it("stays hidden once every fabled character is in play", () => {
    const { wrapper } = mountComponent(FabledModal, {
      stubs: { Token: TokenStub },
      setupStore: (store) => {
        store.commit("players/setFabled", {
          fabled: [...store.state.fabled.values()],
        });
        store.commit("toggleModal", "fabled");
      },
    });
    expect(wrapper.find(".tokens").exists()).toBe(false);
  });

  it("adds the chosen fabled character and closes", async () => {
    const { wrapper, store, mutations } = mountFabledModal();
    const angel = wrapper
      .findAll(".tokens li")
      .wrappers.find((li) => li.text() === "Angel");
    await angel.trigger("click");
    expect(mutations).toEqual([
      {
        type: "players/setFabled",
        payload: { fabled: store.state.fabled.get("angel") },
      },
      { type: "toggleModal", payload: "fabled" },
    ]);
    expect(wrapper.find(".tokens").exists()).toBe(false);
  });

  it("closes from the dialog's close button", async () => {
    const { wrapper, mutations } = mountFabledModal();
    await wrapper.find('.icon-stub[data-icon="times-circle"]').trigger("click");
    expect(mutations).toEqual([{ type: "toggleModal", payload: "fabled" }]);
  });
});
