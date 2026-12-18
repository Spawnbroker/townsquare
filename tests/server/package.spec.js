// @vitest-environment node
import { readFileSync, readdirSync } from "fs";
import { builtinModules, createRequire } from "module";
import { fileURLToPath } from "url";
import { describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
const SERVER_DIR = fileURLToPath(new URL("../../server/", import.meta.url));
const serverPackage = require("../../server/package.json");

/**
 * The packages a server file requires, leaving out Node's built-in modules and relative paths.
 * @param file file name in server/
 * @returns {string[]}
 */
const packagesRequiredBy = (file) =>
  [...readFileSync(SERVER_DIR + file, "utf8").matchAll(/require\("([^"]+)"\)/g)]
    .map((match) => match[1])
    .filter((name) => !name.startsWith(".") && !builtinModules.includes(name));

describe("server/package.json", () => {
  it("lists every package the server code requires", () => {
    const files = readdirSync(SERVER_DIR).filter((file) =>
      file.endsWith(".js"),
    );
    const required = files.flatMap(packagesRequiredBy);
    expect(required).toContain("ws");
    required.forEach((name) =>
      expect(Object.keys(serverPackage.dependencies)).toContain(name),
    );
  });
});
