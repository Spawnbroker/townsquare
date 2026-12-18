const fs = require("fs");

/**
 * Pick the server mode from the environment:
 * - PORT set: plain HTTP on that port, for hosts that terminate TLS in front of the app (Replit, Fly.io, ...)
 * - NODE_ENV=development: plain HTTP on 8081, for local development
 * - otherwise: HTTPS on 8080 with cert.pem and key.pem from the working directory
 * METRICS_TOKEN, if set, turns on GET /metrics for requests that send it as a bearer token.
 * @param env environment variables, usually process.env
 * @param readFile reads a file synchronously (fs.readFileSync; replaceable in tests)
 * @returns {{port: number, tls: ?{cert, key}, mode: string, metricsToken: ?string}}
 * @throws Error with a readable message when PORT is invalid or the cert files can't be read
 */
function getConfig(env, readFile = fs.readFileSync) {
  return { ...getMode(env, readFile), metricsToken: env.METRICS_TOKEN || null };
}

/**
 * The port, TLS settings and mode name part of getConfig.
 * @param env environment variables
 * @param readFile reads a file synchronously
 * @returns {{port: number, tls: ?{cert, key}, mode: string}}
 */
function getMode(env, readFile) {
  if (env.PORT) {
    const port = Number(env.PORT);
    if (!Number.isInteger(port) || port < 0 || port > 65535) {
      throw new Error(`PORT must be a port number, got "${env.PORT}"`);
    }
    return { port, tls: null, mode: "plain HTTP behind a TLS proxy" };
  }
  if (env.NODE_ENV === "development") {
    return { port: 8081, tls: null, mode: "development" };
  }
  try {
    return {
      port: 8080,
      tls: { cert: readFile("cert.pem"), key: readFile("key.pem") },
      mode: "HTTPS",
    };
  } catch (e) {
    throw new Error(
      `HTTPS mode needs cert.pem and key.pem in the working directory (${e.message}). ` +
        "Set PORT to run behind a TLS proxy, or NODE_ENV=development to run locally.",
    );
  }
}

module.exports = { getConfig };
