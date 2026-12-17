import { defineConfig } from "vitest/config";
import vue from "@vitejs/plugin-vue2";

// Vite is only used to run the tests; the app itself is built by Vue CLI (webpack).
export default defineConfig({
  plugins: [vue()],
  test: {
    environment: "jsdom",
    include: ["tests/**/*.spec.js"],
  },
});
