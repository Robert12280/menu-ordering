import {
  APIConnectionError,
  APIConnectionTimeoutError,
  APIError,
} from "openai";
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
Only when the menu image does not print a price for an item, set basePriceTwd to 0 and add a
missing_price warning whose message includes its stable zero-based category/item path, such as
categories[0].items[1]. If the menu explicitly prints 0 or indicates that it is free, set
basePriceTwd to 0 but do not add a missing_price warning solely because the value is 0.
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

const MAX_PROVIDER_CAUSE_DEPTH = 8;

function isObjectLike(value: unknown): value is object {
  return (
    (typeof value === "object" && value !== null) ||
    typeof value === "function"
  );
}

function readCause(value: object): unknown {
  try {
    return "cause" in value
      ? (value as { readonly cause?: unknown }).cause
      : undefined;
  } catch {
    return undefined;
  }
}

function classifyKnownProviderError(
  error: unknown,
): RecognitionProviderError | undefined {
  try {
    const seen = new WeakSet<object>();
    let current: unknown = error;
    let timeout: RecognitionProviderError | undefined;
    let rateLimited: RecognitionProviderError | undefined;
    let retryableUnavailable: RecognitionProviderError | undefined;
    let terminalRejection: RecognitionProviderError | undefined;

    for (let depth = 0; depth < MAX_PROVIDER_CAUSE_DEPTH; depth += 1) {
      if (!isObjectLike(current) || seen.has(current)) {
        break;
      }
      seen.add(current);

      if (current instanceof RecognitionProviderError) {
        return current;
      }

      if (current instanceof APIConnectionTimeoutError) {
        timeout ??= new RecognitionProviderError(
          "timeout",
          true,
          "OpenAI timed out while processing the menu.",
        );
      } else if (current instanceof APIError && current.status === 429) {
        rateLimited ??= new RecognitionProviderError(
          "rate_limited",
          true,
          "OpenAI rate-limited the menu recognition request.",
        );
      } else if (
        current instanceof APIError &&
        current.status !== undefined &&
        current.status >= 500
      ) {
        retryableUnavailable ??= new RecognitionProviderError(
          "provider_unavailable",
          true,
          "OpenAI is temporarily unavailable for menu recognition.",
        );
      } else if (current instanceof APIConnectionError) {
        retryableUnavailable ??= new RecognitionProviderError(
          "provider_unavailable",
          true,
          "OpenAI could not be reached for menu recognition.",
        );
      } else if (
        current instanceof APIError &&
        current.status !== undefined &&
        current.status >= 400 &&
        current.status < 500
      ) {
        terminalRejection ??= new RecognitionProviderError(
          "provider_unavailable",
          false,
          "OpenAI rejected the menu recognition request.",
        );
      }

      current = readCause(current);
    }

    return timeout ?? rateLimited ?? retryableUnavailable ?? terminalRejection;
  } catch {
    return undefined;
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
      const providerError = classifyKnownProviderError(error);
      if (providerError) {
        throw providerError;
      }

      throw new RecognitionProviderError(
        "provider_unavailable",
        false,
        "OpenAI could not complete the menu recognition request.",
      );
    }
  }

  async extract(input: {
    jobId: string;
    imageUrl: string;
    languageHints: readonly ["zh-Hant", "en"];
    pagePosition?: number;
  }): Promise<RecognizedMenu> {
    void input.pagePosition;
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
