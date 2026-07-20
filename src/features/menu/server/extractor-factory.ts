import OpenAI from "openai";
import fixtureDocument from "../../../../tests/fixtures/menu-recognition.json";
import type { VisionMenuExtractor } from "./extractor";
import { FixtureVisionMenuExtractor } from "./fixture-extractor";
import { OpenAiVisionMenuExtractor } from "./openai-extractor";

interface ExtractorFactoryEnv {
  MENU_EXTRACTOR: "openai" | "fake";
  NODE_ENV?: "development" | "test" | "production";
  OPENAI_API_KEY?: string;
}

export function createVisionMenuExtractor(
  env: ExtractorFactoryEnv,
): VisionMenuExtractor {
  if (env.MENU_EXTRACTOR === "fake") {
    if (env.NODE_ENV === "production") {
      throw new Error("Fake menu extraction is disabled in production.");
    }
    return new FixtureVisionMenuExtractor(fixtureDocument.pages);
  }

  if (!env.OPENAI_API_KEY) {
    throw new Error("OpenAI extraction requires OPENAI_API_KEY.");
  }
  return new OpenAiVisionMenuExtractor(
    new OpenAI({ apiKey: env.OPENAI_API_KEY }),
  );
}
