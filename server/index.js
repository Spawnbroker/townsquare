const { startServer } = require("./start");

startServer({ env: process.env, log: console, exit: process.exit });
