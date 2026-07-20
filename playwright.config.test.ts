import { describe, expect, it } from "vitest";
import playwrightConfig, {
  shouldReuseExistingServer,
} from "./playwright.config";

describe("Playwright web server", () => {
  it("binds Next to every interface for the local Edge container", () => {
    const webServer = Array.isArray(playwrightConfig.webServer)
      ? playwrightConfig.webServer[0]
      : playwrightConfig.webServer;

    expect(webServer?.command).toBe(
      "npm run dev -- --hostname 0.0.0.0",
    );
  });

  it("starts an isolated server by default", () => {
    const webServer = Array.isArray(playwrightConfig.webServer)
      ? playwrightConfig.webServer[0]
      : playwrightConfig.webServer;

    expect(webServer?.reuseExistingServer).toBe(false);
  });

  it("reuses a focused manual server only through an explicit opt-in", () => {
    expect(shouldReuseExistingServer({})).toBe(false);
    expect(
      shouldReuseExistingServer({ HOST_E2E_REUSE_SERVER: "true" }),
    ).toBe(false);
    expect(
      shouldReuseExistingServer({ HOST_E2E_REUSE_SERVER: "1" }),
    ).toBe(true);
  });
});
