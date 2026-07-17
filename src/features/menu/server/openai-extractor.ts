import { APIConnectionTimeoutError, APIError } from "openai";
import type { ResponseCreateParamsNonStreaming } from "openai/resources/responses/responses";
import {
  assertRecognizedMenu,
  menuRecognitionJsonSchema,
  type RecognizedMenu,
} from "../../../../shared/menu/recognition-contract";
import type { VisionMenuExtractor } from "./extractor";

const MENU_EXTRACTION_PROMPT = `
Read this restaurant menu image. Return Traditional Chinese and English text as printed.
Extract categories, items, integer TWD base prices, and structured option groups such as size,
spice level, and add-ons. Preserve option price deltas. Do not invent missing content.
Report missing prices, possible duplicates, and unclear option relationships in warnings.
When an item has no printed price, set basePriceTwd to 0 and add a missing_price warning whose
message includes its stable zero-based category/item path, such as categories[0].items[1].
A basePriceTwd of 0 marks an unresolved missing price; it does not mean confirmed free.
`.trim();

function repairPrompt(invalidText: string): string {
  return `
Repair the following invalid menu extraction so it exactly matches the required JSON Schema.
Return only the repaired JSON. Do not invent content that is absent from the invalid extraction.

Invalid extraction:
${invalidText}
`.trim();
}

interface OpenAiResponse {
  output_text: string;
  output?: Array<{
    type?: string;
    content?: Array<{ type?: string; refusal?: string }>;
  }>;
}

interface OpenAiResponsesClient {
  responses: {
    create(request: ResponseCreateParamsNonStreaming): PromiseLike<OpenAiResponse>;
  };
}

export class RecognitionProviderError extends Error {
  constructor(
    readonly code:
      | "timeout"
      | "rate_limited"
      | "provider_unavailable"
      | "refusal"
      | "invalid_schema",
    readonly retryable: boolean,
    message: string,
  ) {
    super(message);
  }
}

function parseRecognizedMenu(outputText: string): RecognizedMenu {
  const recognizedMenu: unknown = JSON.parse(outputText);
  assertRecognizedMenu(recognizedMenu);
  return recognizedMenu;
}

function throwIfRefusal(response: OpenAiResponse): void {
  const refused = response.output?.some((item) =>
    item.content?.some((content) => content.type === "refusal"),
  );

  if (refused) {
    throw new RecognitionProviderError(
      "refusal",
      false,
      "OpenAI refused to process the menu image.",
    );
  }
}

export class OpenAiVisionMenuExtractor implements VisionMenuExtractor {
  constructor(private readonly client: OpenAiResponsesClient) {}

  private async createResponse(
    request: ResponseCreateParamsNonStreaming,
  ): Promise<OpenAiResponse> {
    try {
      return await this.client.responses.create(request);
    } catch (error) {
      if (error instanceof APIConnectionTimeoutError) {
        throw new RecognitionProviderError(
          "timeout",
          true,
          "OpenAI timed out while processing the menu.",
        );
      }

      if (error instanceof APIError && error.status === 429) {
        throw new RecognitionProviderError(
          "rate_limited",
          true,
          "OpenAI rate-limited the menu recognition request.",
        );
      }

      if (error instanceof APIError && error.status && error.status >= 500) {
        throw new RecognitionProviderError(
          "provider_unavailable",
          true,
          "OpenAI is temporarily unavailable for menu recognition.",
        );
      }

      if (
        error instanceof APIError &&
        error.status &&
        error.status >= 400 &&
        error.status < 500
      ) {
        throw new RecognitionProviderError(
          "provider_unavailable",
          false,
          "OpenAI rejected the menu recognition request.",
        );
      }

      throw error;
    }
  }

  async extract(input: {
    jobId: string;
    imageUrl: string;
    languageHints: readonly ["zh-Hant", "en"];
  }): Promise<RecognizedMenu> {
    const response = await this.createResponse({
      model: "gpt-5.6-terra",
      store: false,
      input: [
        {
          role: "user",
          content: [
            { type: "input_text", text: MENU_EXTRACTION_PROMPT },
            { type: "input_image", image_url: input.imageUrl, detail: "high" },
          ],
        },
      ],
      text: {
        format: {
          type: "json_schema",
          name: "recognized_menu",
          strict: true,
          schema: menuRecognitionJsonSchema,
        },
      },
    });
    throwIfRefusal(response);

    try {
      return parseRecognizedMenu(response.output_text);
    } catch {
      const repairedResponse = await this.createResponse({
        model: "gpt-5.6-terra",
        store: false,
        input: [
          {
            role: "user",
            content: [
              { type: "input_text", text: repairPrompt(response.output_text) },
            ],
          },
        ],
        text: {
          format: {
            type: "json_schema",
            name: "recognized_menu",
            strict: true,
            schema: menuRecognitionJsonSchema,
          },
        },
      });
      throwIfRefusal(repairedResponse);

      try {
        return parseRecognizedMenu(repairedResponse.output_text);
      } catch {
        throw new RecognitionProviderError(
          "invalid_schema",
          false,
          "OpenAI returned menu data that remained invalid after one repair.",
        );
      }
    }
  }
}
