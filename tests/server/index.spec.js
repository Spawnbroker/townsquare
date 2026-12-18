// @vitest-environment node
import { spawn } from "child_process";
import { mkdtempSync, rmSync } from "fs";
import { createServer as createNetServer } from "net";
import { tmpdir } from "os";
import { join } from "path";
import { fileURLToPath } from "url";
import { afterEach, describe, expect, it } from "vitest";

// index.js starts a server as soon as it runs, so these tests run it as a separate process
const INDEX = fileURLToPath(new URL("../../server/index.js", import.meta.url));

describe("server/index.js", () => {
  const children = [];
  const tempDirs = [];

  afterEach(() => {
    children.forEach((child) => child.kill());
    children.length = 0;
    tempDirs.forEach((dir) => rmSync(dir, { recursive: true, force: true }));
    tempDirs.length = 0;
  });

  /**
   * Run index.js with the given environment variables (on top of a clean copy of this process's environment).
   * @param env variables to set
   * @param cwd working directory
   * @returns {{child, output: Promise<{code, stdout, stderr}>, started: Promise<string>}}
   */
  const run = (env, cwd = process.cwd()) => {
    const childEnv = { ...process.env, ...env };
    if (!("PORT" in env)) delete childEnv.PORT;
    if (!("NODE_ENV" in env)) delete childEnv.NODE_ENV;
    if (!("METRICS_TOKEN" in env)) delete childEnv.METRICS_TOKEN;
    const child = spawn(process.execPath, [INDEX], { cwd, env: childEnv });
    children.push(child);
    let stdout = "";
    let stderr = "";
    const started = new Promise((resolve) => {
      child.stdout.on("data", (chunk) => {
        stdout += chunk;
        if (stdout.includes("server starting")) resolve(stdout);
      });
    });
    child.stderr.on("data", (chunk) => (stderr += chunk));
    const output = new Promise((resolve) =>
      child.on("exit", (code) => resolve({ code, stdout, stderr })),
    );
    return { child, output, started };
  };

  it("starts in PORT mode and answers health checks", async () => {
    const { started } = run({ PORT: "0" });
    const log = await started;
    expect(log).toMatch(/server starting \(plain HTTP behind a TLS proxy\)/);
    const port = log.match(/on port (\d+)/)[1];
    const response = await fetch(`http://localhost:${port}/healthz`);
    expect(await response.text()).toBe("ok");
  });

  it("serves metrics only when METRICS_TOKEN is set", async () => {
    const withToken = run({ PORT: "0", METRICS_TOKEN: "test-metrics-token" });
    const withoutToken = run({ PORT: "0" });
    const portOf = async ({ started }) =>
      (await started).match(/on port (\d+)/)[1];
    const headers = { Authorization: "Bearer test-metrics-token" };

    const served = await fetch(
      `http://localhost:${await portOf(withToken)}/metrics`,
      { headers },
    );
    expect(served.status).toBe(200);
    expect(await served.text()).toContain("players_concurrent");

    const notServed = await fetch(
      `http://localhost:${await portOf(withoutToken)}/metrics`,
      { headers },
    );
    expect(notServed.status).toBe(404);
  });

  it("exits with a clear message when PORT is invalid", async () => {
    const { output } = run({ PORT: "abc" });
    const { code, stderr } = await output;
    expect(code).toBe(1);
    expect(stderr.trim()).toBe('PORT must be a port number, got "abc"');
  });

  it("exits with a clear message when the port is already in use", async () => {
    const blocker = createNetServer();
    await new Promise((resolve) => blocker.listen(0, resolve));
    const port = blocker.address().port;
    try {
      const { output } = run({ PORT: String(port) });
      const { code, stderr } = await output;
      expect(code).toBe(1);
      expect(stderr.trim()).toBe(
        `Port ${port} is already in use. Is another server running?`,
      );
    } finally {
      blocker.close();
    }
  });

  it("exits with a clear message in HTTPS mode without cert files", async () => {
    const emptyDir = mkdtempSync(join(tmpdir(), "townsquare-no-certs-"));
    tempDirs.push(emptyDir);
    const { output } = run({}, emptyDir);
    const { code, stderr } = await output;
    expect(code).toBe(1);
    expect(stderr).toContain("HTTPS mode needs cert.pem and key.pem");
  });
});
