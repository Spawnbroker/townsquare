module.exports = {
  // served from https://spawnbroker.github.io/townsquare/; change to "/" when using a custom domain
  publicPath: process.env.NODE_ENV === "production" ? "/townsquare/" : "/",
};
