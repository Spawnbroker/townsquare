import { beforeAll, describe, expect, it, vi } from "vitest";

describe("main", () => {
  beforeAll(async () => {
    vi.spyOn(console, "error");
    document.body.innerHTML = '<div id="app"></div>';
    await import("../../src/main");
  });

  it("starts the app in the page's #app element", () => {
    const app = document.querySelector("#app");
    expect(app.querySelector(".intro")).not.toBeNull();
    expect(app.textContent).toContain("Welcome to the (unofficial)");
  });

  it("renders icons as SVGs", () => {
    const gear = document.querySelector('#app .intro svg[data-icon="gear"]');
    expect(gear).not.toBeNull();
  });

  it("starts without errors", () => {
    expect(console.error).not.toHaveBeenCalled();
  });
});
