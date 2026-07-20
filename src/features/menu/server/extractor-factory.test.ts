import { describe, expect, it } from "vitest";
import { FixtureVisionMenuExtractor } from "./fixture-extractor";
import { createVisionMenuExtractor } from "./extractor-factory";

describe("createVisionMenuExtractor", () => {
  it("creates the deterministic fixture extractor without an OpenAI key", () => {
    expect(
      createVisionMenuExtractor({
        MENU_EXTRACTOR: "fake",
        NODE_ENV: "test",
      }),
    ).toBeInstanceOf(FixtureVisionMenuExtractor);
  });

  it("fails closed when fake mode is requested in production", () => {
    expect(() =>
      createVisionMenuExtractor({
        MENU_EXTRACTOR: "fake",
        NODE_ENV: "production",
      }),
    ).toThrow("production");
  });
});
