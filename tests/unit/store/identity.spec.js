import { beforeEach, describe, expect, it } from "vitest";
import { getIdentity, playerIdFor } from "../../../src/store/identity";

// the same pairs as in tests/server/createServer.spec.js, so the app and the server derive ids alike
const KEY_A = "0".repeat(64);
const ID_A = "60e05bd1b195af2f94112fa7197a5c88";
const KEY_B = "1".repeat(64);
const ID_B = "3138bb9bc78df27c473ecfd1410f7bd4";

beforeEach(() => {
  localStorage.clear();
});

describe("playerIdFor", () => {
  it.each([
    [KEY_A, ID_A],
    [KEY_B, ID_B],
  ])("derives the public id from the key %s", async (key, id) => {
    expect(await playerIdFor(key)).toBe(id);
  });
});

describe("getIdentity", () => {
  it("creates a random key on first use and remembers it", async () => {
    const { key, id } = await getIdentity();
    expect(key).toMatch(/^[0-9a-f]{64}$/);
    expect(id).toBe(await playerIdFor(key));
    expect(localStorage.getItem("playerKey")).toBe(key);
    expect(await getIdentity()).toEqual({ key, id });
  });

  it("gives each browser its own key", async () => {
    const first = await getIdentity();
    localStorage.clear();
    const second = await getIdentity();
    expect(second.key).not.toBe(first.key);
    expect(second.id).not.toBe(first.id);
  });

  it("keeps the key saved from an earlier visit", async () => {
    localStorage.setItem("playerKey", KEY_A);
    expect(await getIdentity()).toEqual({ key: KEY_A, id: ID_A });
  });

  it.each(["", "too-short", "Z".repeat(64)])(
    "replaces a saved key that isn't valid (%j)",
    async (saved) => {
      localStorage.setItem("playerKey", saved);
      const { key } = await getIdentity();
      expect(key).toMatch(/^[0-9a-f]{64}$/);
      expect(localStorage.getItem("playerKey")).toBe(key);
    },
  );
});
