const { createServer } = require("./createServer");
const { getConfig } = require("./config");

/**
 * Start the live session relay in the mode the environment picks (see config.js).
 * A problem at startup is reported as one line on log.error, followed by exit(1).
 * @param env environment variables, usually process.env
 * @param log where to report, usually console: { log, error }
 * @param exit ends the process with a status code, usually process.exit
 * @param readFile reads the cert files (fs.readFileSync when left out)
 * @returns {?{server, wss, close}} the relay, which is listening once its server emits "listening"; null when the
 *   configuration is invalid
 */
function startServer({ env, log = console, exit = process.exit, readFile }) {
  let config;
  try {
    config = getConfig(env, readFile);
  } catch (e) {
    log.error(e.message);
    exit(1);
    return null;
  }

  const relay = createServer({
    tls: config.tls,
    metricsToken: config.metricsToken,
  });
  // fail with one clear line, e.g. when the port is taken (ws re-emits server errors on wss)
  const onStartError = (e) => {
    log.error(
      e.code === "EADDRINUSE"
        ? `Port ${config.port} is already in use. Is another server running?`
        : e.message,
    );
    exit(1);
  };
  relay.server.on("error", onStartError);
  relay.wss.on("error", onStartError);
  // no host given: listen on all interfaces, which hosting platforms require
  relay.server.listen(config.port, () => {
    // log the port actually used (differs from config.port when PORT=0 picks a free one)
    log.log(
      `server starting (${config.mode}) on port ${relay.server.address().port}`,
    );
  });
  return relay;
}

module.exports = { startServer };
