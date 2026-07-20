import {
  assertRecognizedMenu,
  type RecognizedMenu,
} from "../../../../shared/menu/recognition-contract";
import type { VisionMenuExtractor } from "./extractor";
import { RecognitionProviderError } from "./openai-extractor";

export class FixtureVisionMenuExtractor implements VisionMenuExtractor {
  private readonly fixtures: RecognizedMenu[];
  private readonly fixtureIndexByJob = new Map<string, number>();

  constructor(fixtures: readonly unknown[]) {
    this.fixtures = fixtures.map((fixture) => {
      assertRecognizedMenu(fixture);
      return structuredClone(fixture);
    });
    if (this.fixtures.length === 0) {
      throw new Error("Fixture extractor requires at least one menu page.");
    }
  }

  async extract(input: {
    jobId: string;
    imageUrl: string;
    languageHints: readonly ["zh-Hant", "en"];
    pagePosition?: number;
  }): Promise<RecognizedMenu> {
    let fixtureIndex = this.fixtureIndexByJob.get(input.jobId);
    if (fixtureIndex === undefined) {
      fixtureIndex = input.pagePosition ?? this.fixtureIndexByJob.size;
      if (
        !Number.isSafeInteger(fixtureIndex) ||
        fixtureIndex < 0 ||
        fixtureIndex >= this.fixtures.length
      ) {
        throw new RecognitionProviderError(
          "invalid_schema",
          false,
          "The local menu fixture does not contain enough pages.",
        );
      }
      this.fixtureIndexByJob.set(input.jobId, fixtureIndex);
    } else if (
      input.pagePosition !== undefined &&
      fixtureIndex !== input.pagePosition
    ) {
      throw new RecognitionProviderError(
        "invalid_schema",
        false,
        "The local menu fixture page position changed for this job.",
      );
    }
    return structuredClone(this.fixtures[fixtureIndex]);
  }
}
