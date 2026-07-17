import { beforeEach, expect, it, vi } from "vitest";

const createBrowserClient = vi.fn(() => ({ kind: "browser-client" }));

vi.mock("@supabase/ssr", () => ({ createBrowserClient }));

beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "publishable-key");
});

it("memoizes the typed browser client", async () => {
  const { getBrowserSupabaseClient } = await import("./browser");

  const first = getBrowserSupabaseClient();
  const second = getBrowserSupabaseClient();

  expect(first).toBe(second);
  expect(createBrowserClient).toHaveBeenCalledOnce();
  expect(createBrowserClient).toHaveBeenCalledWith(
    "https://example.supabase.co",
    "publishable-key",
  );
});
