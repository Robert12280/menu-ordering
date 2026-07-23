import { beforeEach, describe, expect, it, vi } from "vitest";

interface MockServerOptions {
  cookies: {
    getAll(): { name: string; value: string }[];
    setAll(
      cookies: { name: string; value: string; options: { path: string } }[],
    ): void;
  };
}

const createServerClient = vi.fn(
  (...args: [string, string, MockServerOptions]) => {
    void args;
    return { kind: "user-client" };
  },
);
const createClient = vi.fn(() => ({ kind: "service-client" }));
const cookieStore = {
  getAll: vi.fn(() => [{ name: "session", value: "cookie" }]),
  set: vi.fn(),
};

vi.mock("@supabase/ssr", () => ({ createServerClient }));
vi.mock("@supabase/supabase-js", () => ({ createClient }));
vi.mock("next/headers", () => ({ cookies: vi.fn(async () => cookieStore) }));

describe("server Supabase clients", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "publishable-key");
    vi.stubEnv("SUPABASE_SECRET_KEY", "secret-key");
    vi.stubEnv("RATE_LIMIT_HMAC_SECRET", "rate-limit-secret");
    vi.stubEnv("OPENAI_API_KEY", "openai-key");
    vi.stubEnv("APP_INTERNAL_URL", "http://127.0.0.1:3000");
    vi.stubEnv("RECOGNITION_WORKER_SECRET", "worker-secret");
  });

  it("creates a user-scoped SSR client wired to request cookies", async () => {
    const { createUserScopedSupabaseClient } = await import("./server");

    await expect(createUserScopedSupabaseClient()).resolves.toEqual({
      kind: "user-client",
    });
    const options = createServerClient.mock.calls[0]?.[2];
    expect(options).toBeDefined();
    if (!options) throw new Error("SSR client options were not provided");
    expect(options.cookies.getAll()).toEqual([
      { name: "session", value: "cookie" },
    ]);
    options.cookies.setAll([
      { name: "session", value: "next-cookie", options: { path: "/" } },
    ]);
    expect(cookieStore.set).toHaveBeenCalledWith("session", "next-cookie", {
      path: "/",
    });
  });

  it("creates an explicit non-persisted service-role client", async () => {
    const { createServiceRoleSupabaseClient } = await import("./server");

    expect(createServiceRoleSupabaseClient()).toEqual({
      kind: "service-client",
    });
    expect(createClient).toHaveBeenCalledWith(
      "https://example.supabase.co",
      "secret-key",
      {
        auth: {
          autoRefreshToken: false,
          detectSessionInUrl: false,
          persistSession: false,
        },
      },
    );
  });
});
