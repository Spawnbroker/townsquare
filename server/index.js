const { createServer } = require("./createServer");
const { getConfig } = require("./config");

let config;
try {
  config = getConfig(process.env);
} catch (e) {
  console.error(e.message);
  process.exit(1);
}

const { server, wss } = createServer({
  tls: config.tls,
  metricsToken: config.metricsToken,
});
// fail with one clear line, e.g. when the port is taken (ws re-emits server errors on wss)
const onStartError = (e) => {
  console.error(
    e.code === "EADDRINUSE"
      ? `Port ${config.port} is already in use. Is another server running?`
      : e.message,
  );
  process.exit(1);
};
server.on("error", onStartError);
wss.on("error", onStartError);
// no host given: listen on all interfaces, which hosting platforms require
server.listen(config.port, () => {
  // log the port actually used (differs from config.port when PORT=0 picks a free one)
  console.log(
    `server starting (${config.mode}) on port ${server.address().port}`,
  );
});
