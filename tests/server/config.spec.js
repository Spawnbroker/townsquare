// @vitest-environment node
import { createRequire } from "module";
import { describe, expect, it, vi } from "vitest";

// the server is CommonJS, so load it through Node's require
const require = createRequire(import.meta.url);
const { getConfig } = require("../../server/config");

describe("getConfig", () => {
  describe("with PORT set", () => {
    it("serves plain HTTP on that port", () => {
      expect(getConfig({ PORT: "3000" })).toEqual({
        port: 3000,
        tls: null,
        mode: "plain HTTP behind a TLS proxy",
        metricsToken: null,
      });
    });

    it("takes priority over NODE_ENV=development", () => {
      const config = getConfig({ PORT: "3000", NODE_ENV: "development" });
      expect(config.port).toBe(3000);
      expect(config.mode).toBe("plain HTTP behind a TLS proxy");
    });

    it("does not read cert files", () => {
      const readFile = vi.fn();
      getConfig({ PORT: "3000" }, readFile);
      expect(readFile).not.toHaveBeenCalled();
    });

    it("accepts 0, which lets the system pick a free port", () => {
      expect(getConfig({ PORT: "0" }).port).toBe(0);
    });

    it.each(["abc", "-1", "65536", "80.5", "8080abc"])(
      'rejects PORT="%s"',
      (port) => {
        expect(() => getConfig({ PORT: port })).toThrow(
          `PORT must be a port number, got "${port}"`,
        );
      },
    );
  });

  it("serves plain HTTP on 8081 with NODE_ENV=development", () => {
    expect(getConfig({ NODE_ENV: "development" })).toEqual({
      port: 8081,
      tls: null,
      mode: "development",
      metricsToken: null,
    });
  });

  describe("without PORT or NODE_ENV=development", () => {
    it("serves HTTPS on 8080 with cert.pem and key.pem", () => {
      const readFile = vi.fn((name) => `contents of ${name}`);
      expect(getConfig({}, readFile)).toEqual({
        port: 8080,
        tls: { cert: "contents of cert.pem", key: "contents of key.pem" },
        mode: "HTTPS",
        metricsToken: null,
      });
    });

    it("explains what to do when the cert files are missing", () => {
      const readFile = () => {
        throw new Error("ENOENT: no such file or directory, open 'cert.pem'");
      };
      expect(() => getConfig({}, readFile)).toThrow(
        /HTTPS mode needs cert\.pem and key\.pem.*ENOENT.*Set PORT/,
      );
    });
  });

  describe("METRICS_TOKEN", () => {
    it("passes the token on when set", () => {
      const config = getConfig({ PORT: "3000", METRICS_TOKEN: "test-token" });
      expect(config.metricsToken).toBe("test-token");
    });

    it("is null when empty, so metrics stay off", () => {
      expect(getConfig({ PORT: "3000", METRICS_TOKEN: "" }).metricsToken).toBe(
        null,
      );
    });

    it("works in every mode", () => {
      const readFile = () => "contents";
      const env = { METRICS_TOKEN: "test-token" };
      expect(getConfig({ ...env, NODE_ENV: "development" }).metricsToken).toBe(
        "test-token",
      );
      expect(getConfig(env, readFile).metricsToken).toBe("test-token");
    });
  });
});
