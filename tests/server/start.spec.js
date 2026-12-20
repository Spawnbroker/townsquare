// @vitest-environment node
import { createRequire } from "module";
import { createServer as createNetServer } from "net";
import { afterEach, describe, expect, it, vi } from "vitest";

const require = createRequire(import.meta.url);
const { startServer } = require("../../server/start");

describe("startServer", () => {
  const relays = [];

  afterEach(async () => {
    await Promise.all(relays.map((relay) => relay.close()));
    relays.length = 0;
  });

  /**
   * Start the server with a fake log and exit.
   * @param env environment variables
   * @param readFile reads the cert files, optional
   * @returns {{relay, log, exit, exited: Promise<number>, started: Promise<number>}} exited resolves with the code
   *   passed to exit, started with the port once the server has logged that it is starting
   */
  const start = (env, readFile) => {
    let exit;
    const exited = new Promise((resolve) => {
      exit = vi.fn(resolve);
    });
    const log = { error: vi.fn() };
    const logged = new Promise((resolve) => {
      log.log = vi.fn(resolve);
    });
    const relay = startServer({ env, log, exit, readFile });
    if (relay) relays.push(relay);
    const started = logged.then(() => relay.server.address().port);
    return { relay, log, exit, exited, started };
  };

  describe("starting", () => {
    it("listens on the configured port and logs the mode and port", async () => {
      const { started, log, exit } = start({ PORT: "0" });
      const port = await started;
      expect(port).toBeGreaterThan(0);
      expect(log.log).toHaveBeenCalledWith(
        `server starting (plain HTTP behind a TLS proxy) on port ${port}`,
      );
      expect(log.error).not.toHaveBeenCalled();
      expect(exit).not.toHaveBeenCalled();
    });

    it("answers health checks", async () => {
      const port = await start({ PORT: "0" }).started;
      const response = await fetch(`http://localhost:${port}/healthz`);
      expect(await response.text()).toBe("ok");
    });

    it("serves metrics only when METRICS_TOKEN is set", async () => {
      const headers = { Authorization: "Bearer test-metrics-token" };
      const withToken = start({
        PORT: "0",
        METRICS_TOKEN: "test-metrics-token",
      }).started;
      const withoutToken = start({ PORT: "0" }).started;

      const served = await fetch(
        `http://localhost:${await withToken}/metrics`,
        { headers },
      );
      expect(served.status).toBe(200);
      expect(await served.text()).toContain("players_concurrent");

      const notServed = await fetch(
        `http://localhost:${await withoutToken}/metrics`,
        { headers },
      );
      expect(notServed.status).toBe(404);
    });
  });

  describe("failing to start", () => {
    it("exits with a clear message when PORT is invalid", async () => {
      const { relay, log, exited } = start({ PORT: "abc" });
      expect(await exited).toBe(1);
      expect(relay).toBeNull();
      expect(log.error).toHaveBeenCalledWith(
        'PORT must be a port number, got "abc"',
      );
    });

    it("exits with a clear message in HTTPS mode without cert files", async () => {
      const { log, exited } = start({}, () => {
        throw new Error("ENOENT: no such file or directory, open 'cert.pem'");
      });
      expect(await exited).toBe(1);
      expect(log.error).toHaveBeenCalledWith(
        expect.stringContaining("HTTPS mode needs cert.pem and key.pem"),
      );
    });

    it("exits with a clear message when the port is already in use", async () => {
      const blocker = createNetServer();
      await new Promise((resolve) => blocker.listen(0, resolve));
      const { port } = blocker.address();
      try {
        const { log, exited } = start({ PORT: String(port) });
        expect(await exited).toBe(1);
        expect(log.error).toHaveBeenCalledWith(
          `Port ${port} is already in use. Is another server running?`,
        );
      } finally {
        blocker.close();
      }
    });

    it.each(["server", "wss"])(
      "exits with the error's own message for other errors from %s",
      async (source) => {
        const { relay, log, exited, started } = start({ PORT: "0" });
        await started;
        relay[source].emit("error", new Error("something unexpected"));
        expect(await exited).toBe(1);
        expect(log.error).toHaveBeenCalledWith("something unexpected");
      },
    );
  });
});
