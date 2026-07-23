import { describe, expect, it } from "vitest";
import {
  createDeviceCookie,
  normalizeIpAddress,
  readOrCreateDeviceId,
  requestKey,
  resolveClientIp,
} from "./request-identity";

const SECRET = "rate-limit-secret";
const DEVICE_SECRET = "device-cookie-secret";

describe("request identity", () => {
  it("trusts only Vercel's production client IP header", async () => {
    const request = new Request("https://example.com/api/rooms", {
      headers: {
        "x-vercel-forwarded-for": "198.51.100.7",
        "x-forwarded-for": "203.0.113.4",
        "x-real-ip": "203.0.113.5",
      },
    });

    await expect(
      resolveClientIp(request, {
        environment: "production",
        socketAddress: "192.0.2.10",
      }),
    ).resolves.toBe("198.51.100.7");
  });

  it("ignores spoofable production alternatives when Vercel's header is absent", async () => {
    const request = new Request("https://example.com/api/join", {
      headers: {
        "x-forwarded-for": "203.0.113.4",
        "x-real-ip": "203.0.113.5",
      },
    });

    await expect(
      resolveClientIp(request, {
        environment: "production",
        socketAddress: "192.0.2.10",
      }),
    ).rejects.toThrow("client_ip_unavailable");
  });

  it("uses the explicit local socket fallback outside production", async () => {
    const request = new Request("http://localhost:3000/api/join", {
      headers: {
        "x-forwarded-for": "203.0.113.4",
      },
    });

    await expect(
      resolveClientIp(request, {
        environment: "development",
        socketAddress: "::ffff:127.0.0.1",
      }),
    ).resolves.toBe("127.0.0.1");
  });

  it.each([
    ["198.51.100.7", "198.51.100.7"],
    ["::ffff:198.51.100.7", "198.51.100.7"],
    ["2001:0db8:0000:0000:0000:ff00:0042:8329", "2001:db8::ff00:42:8329"],
  ])("normalizes %s to %s", (input, expected) => {
    expect(normalizeIpAddress(input)).toBe(expected);
  });

  it("hashes request keys with HMAC instead of persisting raw IPs", async () => {
    const rawIp = "198.51.100.7";

    const hashed = await requestKey(rawIp, SECRET);

    expect(hashed).toMatch(/^[0-9a-f]{64}$/u);
    expect(hashed).not.toBe(rawIp);
    await expect(requestKey(rawIp, SECRET)).resolves.toBe(hashed);
  });

  it("reuses a valid signed order_device cookie", async () => {
    const cookie = await createDeviceCookie({
      secret: DEVICE_SECRET,
      isProduction: false,
      now: new Date("2026-07-23T12:00:00.000Z"),
      deviceId: "device-123",
    });

    const result = await readOrCreateDeviceId({
      cookieHeader: cookie.value,
      secret: DEVICE_SECRET,
      isProduction: false,
      now: new Date("2026-07-23T12:10:00.000Z"),
    });

    expect(result.deviceId).toBe("device-123");
    expect(result.reusedExisting).toBe(true);
    expect(result.setCookie).toBeNull();
  });

  it("rejects a tampered device cookie and issues a replacement with safe attributes", async () => {
    const result = await readOrCreateDeviceId({
      cookieHeader:
        "order_device=device-123.invalidsig.1784808000; session=ignored",
      secret: DEVICE_SECRET,
      isProduction: true,
      now: new Date("2026-07-23T12:00:00.000Z"),
    });

    expect(result.deviceId).not.toBe("device-123");
    expect(result.reusedExisting).toBe(false);
    expect(result.setCookie).toContain("order_device=");
    expect(result.setCookie).toContain("HttpOnly");
    expect(result.setCookie).toContain("SameSite=Lax");
    expect(result.setCookie).toContain("Path=/");
    expect(result.setCookie).toContain("Max-Age=86400");
    expect(result.setCookie).toContain("Secure");
  });
});
