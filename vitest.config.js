import { fileURLToPath } from "url";
import { defineConfig } from "vitest/config";
import vue from "@vitejs/plugin-vue2";

// Vite is only used to run the tests; the app itself is built by Vue CLI (webpack).
export default defineConfig({
  plugins: [vue()],
  resolve: {
    // match how Vue CLI (webpack) resolves imports in src/
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
    // imports without an extension, e.g. import Modal from "./Modal"
    extensions: [".mjs", ".js", ".json", ".vue"],
  },
  test: {
    environment: "jsdom",
    include: ["tests/**/*.spec.js"],
    setupFiles: ["tests/unit/setup.js"],
    // load components' styles into jsdom, so tests can check styles that change what users can do, like scrolling
    css: { include: [/\.vue/] },
    coverage: {
      provider: "v8",
      // list every source file, so files without tests show up at 0% instead of being left out
      include: ["src/**/*.{js,vue}", "server/**/*.js"],
      // ecosystem.config.js: pm2 process settings, not code. index.js: the server's entry point, which
      // tests/server/index.spec.js runs as a separate process, out of coverage's sight
      exclude: ["server/ecosystem.config.js", "server/index.js"],
      // skipFull: false keeps fully covered files in the terminal table
      // json-summary and json feed the pull request comment (.github/workflows/coverage.yml)
      reporter: [["text", { skipFull: false }], "html", "json-summary", "json"],
      // still write the report when a test fails, so the comment shows up
      reportOnFailure: true,
    },
  },
});
