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
    coverage: {
      provider: "v8",
      // list every source file, so files without tests show up at 0% instead of being left out
      include: ["src/**/*.{js,vue}", "server/**/*.js"],
      // pm2 process settings, not code
      exclude: ["server/ecosystem.config.js"],
      // skipFull: false keeps fully covered files in the terminal table
      reporter: [["text", { skipFull: false }], "html"],
    },
  },
});
