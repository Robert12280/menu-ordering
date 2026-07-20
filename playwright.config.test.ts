import { describe, expect, it } from "vitest";
import playwrightConfig from "./playwright.config";

describe("Playwright web server", () => {
  it("binds Next to every interface for the local Edge container", () => {
    const webServer = Array.isArray(playwrightConfig.webServer)
      ? playwrightConfig.webServer[0]
      : playwrightConfig.webServer;

    expect(webServer?.command).toBe(
      "npm run dev -- --hostname 0.0.0.0",
    );
  });
});
