import { beforeEach, describe, expect, it } from "vitest";
import {
  createHostSession,
  getIdentity,
  hostKeyFor,
  playerIdFor,
  sessionIdFor,
} from "../../../src/store/identity";

// the same pairs as in tests/server/createServer.spec.js, so the app and the server derive ids alike
const KEY_A = "0".repeat(64);
const ID_A = "60e05bd1b195af2f94112fa7197a5c88";
const KEY_B = "1".repeat(64);
const ID_B = "3138bb9bc78df27c473ecfd1410f7bd4";
const HOST_KEY = "2".repeat(64);
const SESSION = "2c0980abfb3e1ca8a252";
const OTHER_HOST_KEY = "3".repeat(64);
const OTHER_SESSION = "778a51aef384a6365f10";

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

describe("sessionIdFor", () => {
  it.each([
    [HOST_KEY, SESSION],
    [OTHER_HOST_KEY, OTHER_SESSION],
  ])("derives the session id from the host key %s", async (key, id) => {
    expect(await sessionIdFor(key)).toBe(id);
  });

  it("gives a different id than a player key would", async () => {
    expect(await sessionIdFor(KEY_A)).not.toBe(ID_A.slice(0, 20));
  });
});

describe("createHostSession", () => {
  it("creates a new session id each time, with its key kept for this browser", async () => {
    const first = await createHostSession();
    const second = await createHostSession();
    expect(first).toMatch(/^[0-9a-f]{20}$/);
    expect(second).not.toBe(first);
    const key = hostKeyFor(second);
    expect(key).toMatch(/^[0-9a-f]{64}$/);
    expect(await sessionIdFor(key)).toBe(second);
  });

  it("forgets the key of the session hosted before", async () => {
    const first = await createHostSession();
    await createHostSession();
    expect(hostKeyFor(first)).toBeNull();
  });

  it("keeps host keys apart from the player key", async () => {
    localStorage.setItem("playerKey", KEY_A);
    const session = await createHostSession();
    expect(hostKeyFor(session)).not.toBe(KEY_A);
    expect(localStorage.getItem("playerKey")).toBe(KEY_A);
  });
});

describe("hostKeyFor", () => {
  it("finds the key of the session this browser hosts", () => {
    localStorage.setItem(
      "hostSession",
      JSON.stringify({ id: SESSION, key: HOST_KEY }),
    );
    expect(hostKeyFor(SESSION)).toBe(HOST_KEY);
  });

  it.each([
    ["another session", JSON.stringify({ id: SESSION, key: HOST_KEY }), "1234"],
    ["no hosted session", null, SESSION],
    ["a saved value that isn't JSON", "not json", SESSION],
    [
      "a saved key that isn't valid",
      JSON.stringify({ id: SESSION, key: "bad" }),
      SESSION,
    ],
  ])("has no key for %s", (_, saved, sessionId) => {
    if (saved !== null) localStorage.setItem("hostSession", saved);
    expect(hostKeyFor(sessionId)).toBeNull();
  });
});
