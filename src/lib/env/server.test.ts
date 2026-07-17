import { describe, expect, it } from "vitest";
import { readServerEnv } from "./server";

const VALID_ENV = {
  NEXT_PUBLIC_SUPABASE_URL: "https://example.supabase.co",
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "publishable-key",
  SUPABASE_SECRET_KEY: "secret-key",
  OPENAI_API_KEY: "openai-key",
  APP_INTERNAL_URL: "http://127.0.0.1:3000",
  RECOGNITION_WORKER_SECRET: "worker-secret",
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
});
