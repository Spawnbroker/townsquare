// @vitest-environment node
import { spawn } from "child_process";
import { fileURLToPath } from "url";
import { afterEach, describe, expect, it } from "vitest";

// index.js starts a server as soon as it runs, so these tests run it as a separate process. They only check that
// the entry point is wired up; start.spec.js tests the startup behaviour itself, in-process.
const INDEX = fileURLToPath(new URL("../../server/index.js", import.meta.url));

describe("server/index.js", () => {
  const children = [];

  afterEach(() => {
    children.forEach((child) => child.kill());
    children.length = 0;
  });

  /**
   * Run index.js with the given environment variables (on top of a clean copy of this process's environment).
   * @param env variables to set
   * @returns {{child, output: Promise<{code, stdout, stderr}>, started: Promise<string>}}
   */
  const run = (env) => {
    const childEnv = { ...process.env, ...env };
    if (!("PORT" in env)) delete childEnv.PORT;
    if (!("NODE_ENV" in env)) delete childEnv.NODE_ENV;
    if (!("METRICS_TOKEN" in env)) delete childEnv.METRICS_TOKEN;
    const child = spawn(process.execPath, [INDEX], { env: childEnv });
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

  it("exits with a clear message when PORT is invalid", async () => {
    const { output } = run({ PORT: "abc" });
    const { code, stderr } = await output;
    expect(code).toBe(1);
    expect(stderr.trim()).toBe('PORT must be a port number, got "abc"');
  });
});
