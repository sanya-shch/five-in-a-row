import { defineConfig } from "vitest/config";

export default defineConfig({
  // relative base keeps the build deployable under any GitHub Pages path
  base: "./",
  build: {
    sourcemap: true,
  },
  test: {
    include: ["src/**/*.test.ts"],
    environment: "node",
  },
});
