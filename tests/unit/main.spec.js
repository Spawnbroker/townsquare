import { beforeAll, describe, expect, it, vi } from "vitest";

describe("main", () => {
  beforeAll(async () => {
    vi.spyOn(console, "error");
    vi.spyOn(console, "warn");
    document.body.innerHTML = '<div id="root"></div>';
    await import("../../src/main");
  });

  it("starts the app inside the page's #root element", () => {
    const app = document.querySelector("#root > #app");
    expect(app.querySelector(".intro")).not.toBeNull();
    expect(app.textContent).toContain("Welcome to the (unofficial)");
  });

  it("renders a single #app element", () => {
    expect(document.querySelectorAll("#app")).toHaveLength(1);
  });

  it("renders icons as SVGs", () => {
    const gear = document.querySelector('#app .intro svg[data-icon="gear"]');
    expect(gear).not.toBeNull();
  });

  it("starts without errors or warnings", () => {
    expect(console.error).not.toHaveBeenCalled();
    expect(console.warn).not.toHaveBeenCalled();
  });
});
