import { APIConnectionTimeoutError, APIError } from "openai";
import { describe, expect, it } from "vitest";
import fixture from "../../../../tests/fixtures/menu-recognition.json";
import { menuRecognitionJsonSchema } from "../../../../shared/menu/recognition-contract";
import {
  OpenAiVisionMenuExtractor,
  RecognitionProviderError,
} from "./openai-extractor";

interface FakeResponse {
  output_text: string;
  output: Array<{
    type?: string;
    content?: Array<{ type?: string; refusal?: string }>;
  }>;
}

function createFakeClient(...results: Array<FakeResponse | Error>) {
  const requests: unknown[] = [];
  const client = {
    responses: {
      create: async (request: unknown) => {
        requests.push(request);
        const result = results.shift();

        if (result === undefined) {
          throw new Error("Fake OpenAI client ran out of responses");
        }

        if (result instanceof Error) {
          throw result;
        }

        return result;
      },
    },
  };

  return { client, requests };
}

function response(outputText: string): FakeResponse {
  return { output_text: outputText, output: [] };
}

function refusalResponse(refusal: string): FakeResponse {
  return {
    output_text: "",
    output: [
      {
        type: "message",
        content: [{ type: "refusal", refusal }],
      },
    ],
  };
}

function apiError(status: number, providerSecret: string): APIError {
  return APIError.generate(
    status,
    { error: { message: providerSecret } },
    undefined,
    new Headers(),
  );
}

describe("OpenAiVisionMenuExtractor", () => {
  it("requests a strict bilingual image extraction and returns the recognized menu", async () => {
    const { client, requests } = createFakeClient(
      response(JSON.stringify(fixture)),
    );
    const extractor = new OpenAiVisionMenuExtractor(client);

    await expect(
      extractor.extract({
        jobId: "job-123",
        imageUrl: "https://private.example/menu.jpg?signature=secret",
        languageHints: ["zh-Hant", "en"],
      }),
    ).resolves.toEqual(fixture);

    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({
      model: "gpt-5.6-terra",
      store: false,
      input: [
        {
          role: "user",
          content: [
            {
              type: "input_text",
              text: expect.stringMatching(/Traditional Chinese.*English/is),
            },
            {
              type: "input_image",
              image_url:
                "https://private.example/menu.jpg?signature=secret",
              detail: "high",
            },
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

    const prompt = JSON.stringify(requests[0]);
    expect(prompt).toContain("basePriceTwd");
    expect(prompt).toContain("missing_price");
    expect(prompt).toContain("categories[0].items[1]");
    expect(prompt).toContain("does not mean confirmed free");
  });

  it("repairs malformed JSON once without resending the image", async () => {
    const invalidText = "{not-json";
    const imageUrl = "https://private.example/menu.jpg?signature=secret";
    const { client, requests } = createFakeClient(
      response(invalidText),
      response(JSON.stringify(fixture)),
    );
    const extractor = new OpenAiVisionMenuExtractor(client);

    await expect(
      extractor.extract({
        jobId: "job-123",
        imageUrl,
        languageHints: ["zh-Hant", "en"],
      }),
    ).resolves.toEqual(fixture);

    expect(requests).toHaveLength(2);
    expect(requests[1]).toMatchObject({
      model: "gpt-5.6-terra",
      store: false,
      input: [
        {
          role: "user",
          content: [
            {
              type: "input_text",
              text: expect.stringMatching(/repair.*\{not-json/is),
            },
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
    expect(JSON.stringify(requests[1])).not.toContain("input_image");
    expect(JSON.stringify(requests[1])).not.toContain(imageUrl);
  });

  it("repairs JSON that fails the recognized-menu schema once", async () => {
    const invalidText = JSON.stringify({
      schemaVersion: 1,
      categories: [],
    });
    const { client, requests } = createFakeClient(
      response(invalidText),
      response(JSON.stringify(fixture)),
    );
    const extractor = new OpenAiVisionMenuExtractor(client);

    await expect(
      extractor.extract({
        jobId: "job-123",
        imageUrl: "https://private.example/menu.jpg?signature=secret",
        languageHints: ["zh-Hant", "en"],
      }),
    ).resolves.toEqual(fixture);

    expect(requests).toHaveLength(2);
    expect(requests[1]).toMatchObject({
      input: [
        {
          content: [
            { type: "input_text", text: expect.stringContaining(invalidText) },
          ],
        },
      ],
    });
    expect(JSON.stringify(requests[1])).not.toContain("input_image");
  });

  it("returns a sanitized terminal invalid-schema error after one failed repair", async () => {
    const invalidText = "INVALID_MODEL_OUTPUT_SECRET";
    const imageUrl = "https://private.example/menu.jpg?signature=IMAGE_SECRET";
    const { client, requests } = createFakeClient(
      response(invalidText),
      response(invalidText),
    );
    const extractor = new OpenAiVisionMenuExtractor(client);

    const error = await extractor
      .extract({
        jobId: "job-123",
        imageUrl,
        languageHints: ["zh-Hant", "en"],
      })
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(RecognitionProviderError);
    expect(error).toMatchObject({ code: "invalid_schema", retryable: false });
    expect((error as Error).message).not.toContain(invalidText);
    expect((error as Error).message).not.toContain(imageUrl);
    expect(requests).toHaveLength(2);
  });

  it("maps a model refusal to a sanitized terminal error without repair", async () => {
    const refusal = "REFUSAL_BODY_SECRET";
    const imageUrl = "https://private.example/menu.jpg?signature=IMAGE_SECRET";
    const { client, requests } = createFakeClient(refusalResponse(refusal));
    const extractor = new OpenAiVisionMenuExtractor(client);

    const error = await extractor
      .extract({
        jobId: "job-123",
        imageUrl,
        languageHints: ["zh-Hant", "en"],
      })
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(RecognitionProviderError);
    expect(error).toMatchObject({ code: "refusal", retryable: false });
    expect((error as Error).message).not.toContain(refusal);
    expect((error as Error).message).not.toContain(imageUrl);
    expect(requests).toHaveLength(1);
  });

  it("maps an OpenAI timeout to a sanitized retryable error", async () => {
    const providerSecret = "sk-provider-timeout-secret";
    const imageUrl = "https://private.example/menu.jpg?signature=IMAGE_SECRET";
    const { client } = createFakeClient(
      new APIConnectionTimeoutError({ message: providerSecret }),
    );
    const extractor = new OpenAiVisionMenuExtractor(client);

    const error = await extractor
      .extract({
        jobId: "job-123",
        imageUrl,
        languageHints: ["zh-Hant", "en"],
      })
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(RecognitionProviderError);
    expect(error).toMatchObject({ code: "timeout", retryable: true });
    expect((error as Error).message).not.toContain(providerSecret);
    expect((error as Error).message).not.toContain(imageUrl);
  });

  it.each([
    [429, "rate_limited"],
    [500, "provider_unavailable"],
    [503, "provider_unavailable"],
  ] as const)(
    "maps OpenAI HTTP %i to retryable %s",
    async (status, expectedCode) => {
      const providerSecret = `PROVIDER_BODY_SECRET_${status}`;
      const { client } = createFakeClient(apiError(status, providerSecret));
      const extractor = new OpenAiVisionMenuExtractor(client);

      const error = await extractor
        .extract({
          jobId: "job-123",
          imageUrl: "https://private.example/menu.jpg?signature=secret",
          languageHints: ["zh-Hant", "en"],
        })
        .catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(RecognitionProviderError);
      expect(error).toMatchObject({ code: expectedCode, retryable: true });
      expect((error as Error).message).not.toContain(providerSecret);
    },
  );

  it.each([400, 401, 403, 404, 409, 422])(
    "maps non-rate-limit OpenAI HTTP %i to a terminal sanitized error",
    async (status) => {
      const providerSecret = `PROVIDER_BODY_SECRET_${status}`;
      const { client } = createFakeClient(apiError(status, providerSecret));
      const extractor = new OpenAiVisionMenuExtractor(client);

      const error = await extractor
        .extract({
          jobId: "job-123",
          imageUrl: "https://private.example/menu.jpg?signature=secret",
          languageHints: ["zh-Hant", "en"],
        })
        .catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(RecognitionProviderError);
      expect(error).toMatchObject({
        code: "provider_unavailable",
        retryable: false,
      });
      expect((error as Error).message).not.toContain(providerSecret);
    },
  );
});
