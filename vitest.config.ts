import react from "@vitejs/plugin-react";
import { configDefaults, defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

export default defineConfig({
  plugins: [react()],
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: {
    environment: "jsdom",
    exclude: [...configDefaults.exclude, ".worktrees/**", "tests/e2e/**"],
    setupFiles: ["./vitest.setup.ts"],
  },
});
