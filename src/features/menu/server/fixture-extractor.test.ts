import { describe, expect, it } from "vitest";
import fixtureDocument from "../../../../tests/fixtures/menu-recognition.json";
import { FixtureVisionMenuExtractor } from "./fixture-extractor";

const input = (jobId: string, pagePosition?: number) => ({
  jobId,
  imageUrl: "http://127.0.0.1/signed-menu-image",
  languageHints: ["zh-Hant", "en"] as const,
  pagePosition,
});

describe("FixtureVisionMenuExtractor", () => {
  it("assigns the two fixed pages in job order and keeps retries stable", async () => {
    const extractor = new FixtureVisionMenuExtractor(fixtureDocument.pages);

    await expect(extractor.extract(input("job-one"))).resolves.toEqual(
      fixtureDocument.pages[0],
    );
    await expect(extractor.extract(input("job-two"))).resolves.toEqual(
      fixtureDocument.pages[1],
    );
    await expect(extractor.extract(input("job-one"))).resolves.toEqual(
      fixtureDocument.pages[0],
    );
  });

  it("does not share mutable fixture objects with callers", async () => {
    const extractor = new FixtureVisionMenuExtractor(fixtureDocument.pages);
    const first = await extractor.extract(input("job-one"));
    first.categories[0].name = "mutated";

    await expect(extractor.extract(input("job-one"))).resolves.toEqual(
      fixtureDocument.pages[0],
    );
  });

  it("uses the database page position across isolated worker instances", async () => {
    const firstWorker = new FixtureVisionMenuExtractor(fixtureDocument.pages);
    const secondWorker = new FixtureVisionMenuExtractor(fixtureDocument.pages);

    await expect(firstWorker.extract(input("job-one", 0))).resolves.toEqual(
      fixtureDocument.pages[0],
    );
    await expect(secondWorker.extract(input("job-two", 1))).resolves.toEqual(
      fixtureDocument.pages[1],
    );
  });

  it("fails safely when the database position has no fixture page", async () => {
    const extractor = new FixtureVisionMenuExtractor(fixtureDocument.pages);

    await expect(extractor.extract(input("job-three", 2))).rejects.toMatchObject(
      { code: "invalid_schema", retryable: false },
    );
  });
});
