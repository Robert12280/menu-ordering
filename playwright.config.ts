import { defineConfig, devices } from "@playwright/test";

export function shouldReuseExistingServer(
  environment: Record<string, string | undefined> = process.env,
) {
  return environment.HOST_E2E_REUSE_SERVER === "1";
}

export default defineConfig({
  testDir: "./tests/e2e",
  use: { baseURL: "http://127.0.0.1:3000", trace: "retain-on-failure" },
  webServer: {
    command: "npm run dev -- --hostname 0.0.0.0",
    url: "http://127.0.0.1:3000",
    reuseExistingServer: shouldReuseExistingServer(),
    stderr: "pipe",
  },
  projects: [
    { name: "mobile-chrome", use: devices["Pixel 7"] },
    { name: "mobile-safari", use: devices["iPhone 14"] },
  ],
});
