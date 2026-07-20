import {
  APIConnectionError,
  APIConnectionTimeoutError,
  APIError,
} from "openai";
import { describe, expect, it } from "vitest";
import fixtureDocument from "../../../../tests/fixtures/menu-recognition.json";
import { menuRecognitionJsonSchema } from "../../../../shared/menu/recognition-contract";
import {
  OpenAiVisionMenuExtractor,
  RecognitionProviderError,
} from "./openai-extractor";

const fixture = fixtureDocument.pages[1];

interface FakeResponse {
  output_text: string;
  output: Array<{
    type?: string;
    content?: Array<{ type?: string; refusal?: string }>;
  }>;
}

interface FakeThrown {
  kind: "thrown";
  value: unknown;
}

function createFakeClient(...results: Array<FakeResponse | Error | FakeThrown>) {
  const requests: unknown[] = [];
  const client = {
    responses: {
      create: async (request: unknown): Promise<FakeResponse> => {
        requests.push(request);
        const result = results.shift();

        if (result === undefined) {
          throw new Error("Fake OpenAI client ran out of responses");
        }

        if (result instanceof Error) {
          throw result;
        }

        if ("kind" in result) {
          throw result.value;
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

function thrown(value: unknown): FakeThrown {
  return { kind: "thrown", value };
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

function wrappedError(cause: Error): Error {
  return new Error("WRAPPER_URL_https://private.example/secret?key=sk-secret", {
    cause,
  });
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
    expect(prompt).toContain(
      "Only when the menu image does not print a price for an item",
    );
    expect(prompt).toContain("explicitly prints 0 or indicates that it is free");
    expect(prompt).toContain(
      "do not add a missing_price warning solely because the value is 0",
    );
    expect(prompt).not.toContain("marks an unresolved missing price");
  });

  it("accepts an explicitly free item without a missing-price warning", async () => {
    const explicitlyFreeMenu = structuredClone(fixture);
    explicitlyFreeMenu.categories[0].items[0].basePriceTwd = 0;
    const { client, requests } = createFakeClient(
      response(JSON.stringify(explicitlyFreeMenu)),
    );
    const extractor = new OpenAiVisionMenuExtractor(client);

    await expect(
      extractor.extract({
        jobId: "job-123",
        imageUrl: "https://private.example/free-item.jpg?signature=secret",
        languageHints: ["zh-Hant", "en"],
      }),
    ).resolves.toEqual(explicitlyFreeMenu);

    expect(explicitlyFreeMenu.warnings).toEqual([]);
    expect(requests).toHaveLength(1);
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

  it("repairs an empty initial output once", async () => {
    const { client, requests } = createFakeClient(
      response(""),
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
    expect(JSON.stringify(requests[1])).not.toContain("input_image");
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

  it("returns terminal invalid-schema after an empty repair output", async () => {
    const { client, requests } = createFakeClient(response(""), response(""));
    const extractor = new OpenAiVisionMenuExtractor(client);

    const error = await extractor
      .extract({
        jobId: "job-123",
        imageUrl: "https://private.example/menu.jpg?signature=secret",
        languageHints: ["zh-Hant", "en"],
      })
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(RecognitionProviderError);
    expect(error).toMatchObject({ code: "invalid_schema", retryable: false });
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
    const { client, requests } = createFakeClient(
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
    expect(requests).toHaveLength(1);
  });

  it.each([
    {
      name: "cause-wrapped timeout",
      error: wrappedError(
        new APIConnectionTimeoutError({ message: "INNER_TIMEOUT_SECRET" }),
      ),
      code: "timeout",
      retryable: true,
    },
    {
      name: "cause-wrapped 429",
      error: wrappedError(apiError(429, "INNER_429_BODY_SECRET")),
      code: "rate_limited",
      retryable: true,
    },
    {
      name: "cause-wrapped 503",
      error: wrappedError(apiError(503, "INNER_503_BODY_SECRET")),
      code: "provider_unavailable",
      retryable: true,
    },
    {
      name: "cause-wrapped 400",
      error: wrappedError(apiError(400, "INNER_400_BODY_SECRET")),
      code: "provider_unavailable",
      retryable: false,
    },
    {
      name: "direct connection error",
      error: new APIConnectionError({ message: "CONNECTION_BODY_SECRET" }),
      code: "provider_unavailable",
      retryable: true,
    },
    {
      name: "cause-wrapped connection error",
      error: wrappedError(
        new APIConnectionError({ message: "INNER_CONNECTION_BODY_SECRET" }),
      ),
      code: "provider_unavailable",
      retryable: true,
    },
  ] as const)(
    "classifies $name through a sanitized cause chain",
    async ({ error: providerError, code, retryable }) => {
      const { client, requests } = createFakeClient(providerError);
      const extractor = new OpenAiVisionMenuExtractor(client);

      const error = await extractor
        .extract({
          jobId: "job-123",
          imageUrl: "https://private.example/menu.jpg?signature=IMAGE_SECRET",
          languageHints: ["zh-Hant", "en"],
        })
        .catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(RecognitionProviderError);
      expect(error).toMatchObject({ code, retryable });
      expect((error as Error).message).not.toContain("SECRET");
      expect(requests).toHaveLength(1);
    },
  );

  it("preserves a RecognitionProviderError found in the cause chain", async () => {
    const providerError = new RecognitionProviderError(
      "rate_limited",
      true,
      "Already normalized.",
    );
    const { client, requests } = createFakeClient(wrappedError(providerError));
    const extractor = new OpenAiVisionMenuExtractor(client);

    const error = await extractor
      .extract({
        jobId: "job-123",
        imageUrl: "https://private.example/menu.jpg?signature=secret",
        languageHints: ["zh-Hant", "en"],
      })
      .catch((caught: unknown) => caught);

    expect(error).toBe(providerError);
    expect(requests).toHaveLength(1);
  });

  it.each([
    ["Error", new Error("UNKNOWN_SENSITIVE_URL_key=sk-secret_BODY")],
    [
      "cause-wrapped Error",
      wrappedError(new Error("INNER_UNKNOWN_SENSITIVE_URL_key=sk-secret_BODY")),
    ],
    ["string", "UNKNOWN_SENSITIVE_URL_key=sk-secret_BODY"],
    [
      "object",
      {
        message: "UNKNOWN_SENSITIVE_URL_key=sk-secret_BODY",
        providerBody: { private: true },
      },
    ],
  ] as const)("sanitizes an unknown thrown %s", async (_kind, thrownValue) => {
    const { client, requests } = createFakeClient(thrown(thrownValue));
    const extractor = new OpenAiVisionMenuExtractor(client);

    const error = await extractor
      .extract({
        jobId: "job-123",
        imageUrl: "https://private.example/menu.jpg?signature=IMAGE_SECRET",
        languageHints: ["zh-Hant", "en"],
      })
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(RecognitionProviderError);
    expect(error).toMatchObject({
      code: "provider_unavailable",
      retryable: false,
      message: "OpenAI could not complete the menu recognition request.",
    });
    expect((error as Error).message).not.toContain("SENSITIVE");
    expect(requests).toHaveLength(1);
  });

  it("sanitizes an unknown cyclic cause without looping", async () => {
    const cyclicError = new Error("CYCLIC_SENSITIVE_URL_key=sk-secret_BODY");
    (cyclicError as Error & { cause?: unknown }).cause = cyclicError;
    const { client, requests } = createFakeClient(cyclicError);
    const extractor = new OpenAiVisionMenuExtractor(client);

    const error = await extractor
      .extract({
        jobId: "job-123",
        imageUrl: "https://private.example/menu.jpg?signature=IMAGE_SECRET",
        languageHints: ["zh-Hant", "en"],
      })
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(RecognitionProviderError);
    expect(error).toMatchObject({
      code: "provider_unavailable",
      retryable: false,
      message: "OpenAI could not complete the menu recognition request.",
    });
    expect((error as Error).message).not.toContain("SENSITIVE");
    expect(requests).toHaveLength(1);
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
