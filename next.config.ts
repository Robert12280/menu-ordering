import type { NextConfig } from "next";

function normalizeSupabaseOrigin(value: string | undefined): string | null {
  if (!value) return null;
  try {
    return new URL(value).origin;
  } catch {
    return null;
  }
}

function websocketOrigin(origin: string): string {
  return origin.replace(/^http/u, "ws");
}

function contentSecurityPolicy(nodeEnv = process.env.NODE_ENV) {
  const supabaseOrigin = normalizeSupabaseOrigin(process.env.NEXT_PUBLIC_SUPABASE_URL);
  const connectSrc = ["'self'"];
  const imgSrc = ["'self'", "blob:", "data:"];
  const scriptSrc = ["'self'", "'unsafe-inline'"];

  if (supabaseOrigin) {
    connectSrc.push(supabaseOrigin, websocketOrigin(supabaseOrigin));
    imgSrc.push(supabaseOrigin);
  }
  if (nodeEnv === "development") scriptSrc.push("'unsafe-eval'");

  return [
    "default-src 'self'",
    "base-uri 'self'",
    "frame-ancestors 'none'",
    "form-action 'self'",
    "object-src 'none'",
    "script-src " + scriptSrc.join(" "),
    "style-src 'self' 'unsafe-inline'",
    "img-src " + imgSrc.join(" "),
    "font-src 'self' data:",
    "connect-src " + connectSrc.join(" "),
  ].join("; ");
}

const nextConfig: NextConfig = {
  allowedDevOrigins: ["127.0.0.1"],
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: contentSecurityPolicy() },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=(), browsing-topics=()",
          },
        ],
      },
    ];
  },
};

export default nextConfig;
