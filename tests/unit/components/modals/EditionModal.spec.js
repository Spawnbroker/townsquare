import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mountComponent } from "../../helpers/mount";
import EditionModal from "../../../../src/components/modals/EditionModal.vue";

const SCRIPT = [
  { id: "_meta", name: "My Script", author: "Sam" },
  "washerwoman",
  { id: "imp" },
  "doomsayer",
];

const mountEditionModal = ({ open = true } = {}) =>
  mountComponent(EditionModal, {
    setupStore: (store) => {
      if (open) store.commit("toggleModal", "edition");
    },
  });

// loading a script reads it asynchronously (fetch, the clipboard or a file)
const settle = () => new Promise((resolve) => setTimeout(resolve));

const item = (wrapper, selector, label) =>
  wrapper.findAll(selector).wrappers.find((li) => li.text().includes(label));

const button = (wrapper, label) => item(wrapper, ".button", label);

const openCustom = async (wrapper) => {
  await item(wrapper, ".editions li", "Custom Script").trigger("click");
};

const types = (mutations) => mutations.map(({ type }) => type);

// what loading SCRIPT commits, whichever way it was loaded
const expectScriptLoaded = (mutations, store) => {
  expect(types(mutations)).toEqual([
    "setCustomRoles",
    "setEdition",
    "players/setFabled",
  ]);
  expect(mutations[0].payload.map(({ id }) => id)).toEqual([
    "washerwoman",
    "imp",
    "doomsayer",
  ]);
  expect(mutations[1].payload).toEqual({
    name: "My Script",
    author: "Sam",
    id: "custom",
  });
  expect(mutations[2].payload).toEqual({
    fabled: [store.state.fabled.get("doomsayer")],
  });
};

let fetch;
let alert;

beforeEach(() => {
  fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => SCRIPT });
  vi.stubGlobal("fetch", fetch);
  alert = vi.spyOn(window, "alert").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("EditionModal", () => {
  it("is hidden until opened", () => {
    const { wrapper } = mountEditionModal({ open: false });
    expect(wrapper.find(".editions").exists()).toBe(false);
  });

  it("closes from the dialog's close button", async () => {
    const { wrapper, mutations } = mountEditionModal();
    await wrapper.find('.icon-stub[data-icon="times-circle"]').trigger("click");
    expect(mutations).toEqual([{ type: "toggleModal", payload: "edition" }]);
  });

  describe("official editions", () => {
    it("lists each edition with its logo, then custom scripts", () => {
      const { wrapper } = mountEditionModal();
      const editions = wrapper.findAll("ul.editions li").wrappers;
      expect(editions.map((li) => li.text())).toEqual([
        "Trouble Brewing",
        "Bad Moon Rising",
        "Sects & Violets",
        "Laissez un Faire",
        "Custom Script / Characters",
      ]);
      expect(editions[1].attributes("style")).toContain("editions/bmr.png");
    });

    it("selects an edition and closes", async () => {
      const { wrapper, mutations } = mountEditionModal();
      await item(wrapper, ".editions li", "Bad Moon Rising").trigger("click");
      expect(types(mutations)).toEqual(["setEdition"]);
      expect(mutations[0].payload.id).toBe("bmr");
      expect(wrapper.find(".editions").exists()).toBe(false);
    });
  });

  describe("custom scripts", () => {
    it("explains how to load one and lists popular scripts", async () => {
      const { wrapper } = mountEditionModal();
      await openCustom(wrapper);
      expect(wrapper.find("h3").text()).toBe("Load custom script / characters");
      expect(wrapper.findAll(".scripts li").at(0).text()).toBe(
        "Deadly Penance Day",
      );
      expect(wrapper.findAll(".button").wrappers.map((b) => b.text())).toEqual([
        "Upload JSON",
        "Enter URL",
        "Use JSON from Clipboard",
        "Back",
      ]);
    });

    it("goes back to the editions", async () => {
      const { wrapper } = mountEditionModal();
      await openCustom(wrapper);
      await button(wrapper, "Back").trigger("click");
      expect(wrapper.find("h3").text()).toBe("Select an edition:");
    });

    describe("from a URL", () => {
      it("loads the script at the entered URL", async () => {
        vi.spyOn(window, "prompt").mockReturnValue(
          "https://example.com/script.json",
        );
        const { wrapper, store, mutations } = mountEditionModal();
        await openCustom(wrapper);
        await button(wrapper, "Enter URL").trigger("click");
        await settle();
        expect(fetch).toHaveBeenCalledWith("https://example.com/script.json");
        expectScriptLoaded(mutations, store);
      });

      it("does nothing when the prompt is cancelled", async () => {
        vi.spyOn(window, "prompt").mockReturnValue(null);
        const { wrapper, mutations } = mountEditionModal();
        await openCustom(wrapper);
        await button(wrapper, "Enter URL").trigger("click");
        await settle();
        expect(fetch).not.toHaveBeenCalled();
        expect(mutations).toEqual([]);
      });

      it("loads a popular script when it is clicked", async () => {
        const { wrapper, store, mutations } = mountEditionModal();
        await openCustom(wrapper);
        await item(wrapper, ".scripts li", "Catfishing").trigger("click");
        await settle();
        expect(fetch.mock.calls[0][0]).toMatch(/catfishing\.json$/);
        expectScriptLoaded(mutations, store);
      });

      it("reports a failed request and lets the user retry", async () => {
        fetch.mockRejectedValueOnce(new TypeError("Failed to fetch"));
        const { wrapper, store, mutations } = mountEditionModal();
        await openCustom(wrapper);
        await item(wrapper, ".scripts li", "Catfishing").trigger("click");
        await settle();
        expect(alert).toHaveBeenCalledWith(
          "Error loading custom script: Failed to fetch",
        );
        expect(mutations).toEqual([]);

        await item(wrapper, ".scripts li", "Catfishing").trigger("click");
        await settle();
        expectScriptLoaded(mutations, store);
      });

      it("reports an HTTP error without reading the response as a script", async () => {
        const json = vi.fn().mockResolvedValue(SCRIPT);
        fetch.mockResolvedValue({ ok: false, status: 404, json });
        const { wrapper, mutations } = mountEditionModal();
        await openCustom(wrapper);
        await item(wrapper, ".scripts li", "Catfishing").trigger("click");
        await settle();
        expect(alert).toHaveBeenCalledWith(
          "Error loading custom script: HTTP 404",
        );
        expect(json).not.toHaveBeenCalled();
        expect(mutations).toEqual([]);
      });

      it("explains when the file isn't valid JSON", async () => {
        fetch.mockResolvedValue({
          ok: true,
          json: async () => {
            throw new SyntaxError("Unexpected token");
          },
        });
        const { wrapper, mutations } = mountEditionModal();
        await openCustom(wrapper);
        await item(wrapper, ".scripts li", "Catfishing").trigger("click");
        await settle();
        expect(alert).toHaveBeenCalledWith(
          "Error loading custom script: Unexpected token",
        );
        expect(mutations).toEqual([]);
      });
    });

    describe("from the clipboard", () => {
      const clipboardHolds = (text) =>
        Object.defineProperty(navigator, "clipboard", {
          value: { readText: async () => text },
          configurable: true,
        });

      it("loads the script on the clipboard", async () => {
        clipboardHolds(JSON.stringify(SCRIPT));
        const { wrapper, store, mutations } = mountEditionModal();
        await openCustom(wrapper);
        await button(wrapper, "Use JSON from Clipboard").trigger("click");
        await settle();
        expectScriptLoaded(mutations, store);
      });

      it("explains when the clipboard doesn't hold JSON", async () => {
        clipboardHolds("not json");
        const { wrapper, mutations } = mountEditionModal();
        await openCustom(wrapper);
        await button(wrapper, "Use JSON from Clipboard").trigger("click");
        await settle();
        expect(alert.mock.calls[0][0]).toMatch(
          /^Error reading custom script: /,
        );
        expect(mutations).toEqual([]);
      });
    });

    describe("from a file", () => {
      const upload = async (wrapper, contents) => {
        const input = wrapper.find("input[type='file']");
        const file = new File([contents], "custom-list.json", {
          type: "application/json",
        });
        Object.defineProperty(input.element, "files", {
          value: [file],
          configurable: true,
        });
        await input.trigger("change");
        await vi.waitFor(() => {
          if (!alert.mock.calls.length && input.element.value !== "") {
            throw new Error("still reading");
          }
        });
        return input;
      };

      it("opens the file picker", async () => {
        const { wrapper } = mountEditionModal();
        await openCustom(wrapper);
        const click = vi.spyOn(
          wrapper.find("input[type='file']").element,
          "click",
        );
        await button(wrapper, "Upload JSON").trigger("click");
        expect(click).toHaveBeenCalled();
      });

      it("loads the uploaded script", async () => {
        const { wrapper, store, mutations } = mountEditionModal();
        await openCustom(wrapper);
        await upload(wrapper, JSON.stringify(SCRIPT));
        await vi.waitFor(() => expect(mutations).toHaveLength(3));
        expectScriptLoaded(mutations, store);
      });

      it("explains when the file isn't valid JSON", async () => {
        const { wrapper, mutations } = mountEditionModal();
        await openCustom(wrapper);
        await upload(wrapper, "not json");
        await vi.waitFor(() => expect(alert).toHaveBeenCalled());
        expect(alert.mock.calls[0][0]).toMatch(
          /^Error reading custom script: /,
        );
        expect(mutations).toEqual([]);
      });

      it("ignores an empty file", async () => {
        const { wrapper, mutations } = mountEditionModal();
        await openCustom(wrapper);
        const input = wrapper.find("input[type='file']");
        Object.defineProperty(input.element, "files", {
          value: [new File([], "empty.json")],
          configurable: true,
        });
        await input.trigger("change");
        await settle();
        expect(mutations).toEqual([]);
      });
    });

    describe("reading the script", () => {
      const load = async (script) => {
        const mounted = mountEditionModal();
        fetch.mockResolvedValue({ ok: true, json: async () => script });
        await openCustom(mounted.wrapper);
        await item(mounted.wrapper, ".scripts li", "Catfishing").trigger(
          "click",
        );
        await settle();
        return mounted;
      };

      it("closes once loaded, and opens on the editions next time", async () => {
        const { wrapper, store } = await load(SCRIPT);
        expect(wrapper.find(".editions").exists()).toBe(false);
        store.commit("toggleModal", "edition");
        await wrapper.vm.$nextTick();
        expect(wrapper.find("h3").text()).toBe("Select an edition:");
      });

      it("works without a _meta entry or fabled", async () => {
        const { mutations } = await load(["washerwoman", "imp"]);
        expect(types(mutations)).toEqual(["setCustomRoles", "setEdition"]);
        expect(mutations[1].payload).toEqual({ id: "custom" });
      });

      it("ignores an empty script", async () => {
        const { wrapper, mutations } = await load([]);
        expect(mutations).toEqual([]);
        expect(wrapper.find("h3").text()).toBe(
          "Load custom script / characters",
        );
      });
    });
  });
});
