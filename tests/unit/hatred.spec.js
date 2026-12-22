import { describe, expect, it } from "vitest";
import hatredJSON from "../../src/hatred.json";
import rolesJSON from "../../src/roles.json";
import fabledJSON from "../../src/fabled.json";

const known = new Set([...rolesJSON, ...fabledJSON].map(({ id }) => id));

const pairs = hatredJSON.flatMap(({ id, hatred }) =>
  hatred.map((jinx) => ({ first: id, second: jinx.id, reason: jinx.reason })),
);

describe("hatred.json", () => {
  it("only jinxes characters the app knows", () => {
    const unknown = pairs
      .flatMap(({ first, second }) => [first, second])
      .filter((id) => !known.has(id));
    expect(unknown).toEqual([]);
  });

  it("explains every jinx", () => {
    expect(pairs.filter(({ reason }) => !reason.trim())).toEqual([]);
  });

  it("lists each pair of characters once", () => {
    const keys = pairs.map(({ first, second }) =>
      [first, second].sort().join("&"),
    );
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("jinxes characters released after the original editions", () => {
    const has = (a, b) =>
      pairs.some(({ first, second }) => first === a && second === b);
    expect(has("summoner", "kazali")).toBe(true);
    expect(has("vizier", "alsaahir")).toBe(true);
    expect(has("plaguedoctor", "wraith")).toBe(true);
  });
});
