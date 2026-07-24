import { ESLint } from "eslint";
import { describe, expect, it } from "vitest";

describe("ESLint config", () => {
  it("ignores repository-local Git worktrees", async () => {
    const eslint = new ESLint();

    await expect(
      eslint.isPathIgnored(".worktrees/example/src/example.ts"),
    ).resolves.toBe(true);
  });
});
