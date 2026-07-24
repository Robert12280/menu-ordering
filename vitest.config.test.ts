import { describe, expect, it } from "vitest";
import { loadConfigFromFile } from "vite";

describe("vitest config", () => {
  it("keeps Playwright end-to-end specs out of the unit test runner", async () => {
    const loaded = await loadConfigFromFile(
      { command: "serve", mode: "test" },
      "vitest.config.ts",
    );

    expect(loaded?.config).toMatchObject({
      test: {
        exclude: expect.arrayContaining(["tests/e2e/**"]),
      },
    });
  });

  it("keeps nested Git worktrees out of the unit test runner", async () => {
    const loaded = await loadConfigFromFile(
      { command: "serve", mode: "test" },
      "vitest.config.ts",
    );

    expect(loaded?.config).toMatchObject({
      test: {
        exclude: expect.arrayContaining([".worktrees/**"]),
      },
    });
  });
});
