import { beforeEach, describe, expect, it, vi } from "vitest";

describe("next.config security headers", () => {
  beforeEach(() => {
    vi.resetModules();
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  });

  it("builds restrictive defaults without placeholder Supabase origins", async () => {
    const config = (await import("./next.config")).default;
    const headers = await config.headers?.();
    const root = headers?.[0];
    const csp = root?.headers.find((header) => header.key === "Content-Security-Policy")?.value;

    expect(root?.source).toBe("/:path*");
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("img-src 'self' blob: data:");
    expect(csp).toContain("connect-src 'self'");
    expect(csp).not.toContain("openai");
    expect(csp).not.toContain("undefined");
    expect(root?.headers).toEqual(
      expect.arrayContaining([
        { key: "X-Frame-Options", value: "DENY" },
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      ]),
    );
  });

  it("allows only the configured Supabase HTTP and WebSocket origins", async () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://project-ref.supabase.co";

    const config = (await import("./next.config")).default;
    const headers = await config.headers?.();
    const csp = headers?.[0]?.headers.find(
      (header) => header.key === "Content-Security-Policy",
    )?.value;

    expect(csp).toContain("https://project-ref.supabase.co");
    expect(csp).toContain("wss://project-ref.supabase.co");
    expect(csp).not.toContain("*");
    expect(csp).not.toContain("unsafe-eval");
  });
});
