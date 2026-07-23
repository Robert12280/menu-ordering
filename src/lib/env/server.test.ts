import { describe, expect, it } from "vitest";
import { readServerEnv } from "./server";

const VALID_ENV = {
  NEXT_PUBLIC_SUPABASE_URL: "https://example.supabase.co",
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "publishable-key",
  SUPABASE_SECRET_KEY: "secret-key",
  RATE_LIMIT_HMAC_SECRET: "rate-limit-secret",
  OPENAI_API_KEY: "openai-key",
  APP_INTERNAL_URL: "http://127.0.0.1:3000",
  RECOGNITION_WORKER_SECRET: "worker-secret",
  MENU_EXTRACTOR: "openai" as const,
};

describe("readServerEnv", () => {
  it("returns the validated server configuration", () => {
    expect(readServerEnv(VALID_ENV)).toEqual(VALID_ENV);
  });

  it("rejects missing Supabase credentials", () => {
    expect(() =>
      readServerEnv({ ...VALID_ENV, SUPABASE_SECRET_KEY: "" }),
    ).toThrow("Invalid server environment");
  });

  it("allows local fake extraction without an OpenAI key", () => {
    const withoutOpenAi = { ...VALID_ENV, OPENAI_API_KEY: undefined };

    expect(
      readServerEnv({
        ...withoutOpenAi,
        MENU_EXTRACTOR: "fake",
        NODE_ENV: "test",
      }),
    ).toMatchObject({ MENU_EXTRACTOR: "fake", NODE_ENV: "test" });
  });

  it("rejects fake extraction in production", () => {
    expect(() =>
      readServerEnv({
        ...VALID_ENV,
        MENU_EXTRACTOR: "fake",
        NODE_ENV: "production",
      }),
    ).toThrow("Invalid server environment");
  });

  it("requires an OpenAI key for the real extractor", () => {
    expect(() =>
      readServerEnv({ ...VALID_ENV, OPENAI_API_KEY: "" }),
    ).toThrow("Invalid server environment");
  });
});
