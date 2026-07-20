import type { RecognizedMenu } from "../../../../shared/menu/recognition-contract";

export interface VisionMenuExtractor {
  extract(input: {
    jobId: string;
    imageUrl: string;
    languageHints: readonly ["zh-Hant", "en"];
    pagePosition?: number;
  }): Promise<RecognizedMenu>;
}
