import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createDeviceCookie,
  normalizeIpAddress,
  readOrCreateDeviceId,
  requestKey,
  resolveClientIp,
} from "./request-identity";

const SECRET = "rate-limit-secret";
const DEVICE_SECRET = "device-cookie-secret";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("request identity", () => {
  it("selects the first valid token from a trusted multi-value Vercel header", async () => {
    await expect(
      resolveClientIp(" , 198.51.100.7, 203.0.113.4 "),
    ).resolves.toBe("198.51.100.7");
  });

  it("trims and normalizes IPv4 and IPv6 tokens from a trusted header", async () => {
    await expect(
      resolveClientIp(" ::ffff:198.51.100.7 , 2001:0db8:0000:0000:0000:ff00:0042:8329 "),
    ).resolves.toBe("198.51.100.7");
    await expect(
      resolveClientIp(" garbage, 2001:0db8:0000:0000:0000:ff00:0042:8329 "),
    ).resolves.toBe("2001:db8::ff00:42:8329");
  });

  it.each([null, "", " , , ", "garbage, example.com", "unknown"])(
    "rejects malformed trusted header input %p with a controlled error",
    async (value) => {
      await expect(resolveClientIp(value)).rejects.toMatchObject({
        code: value ? "invalid_client_ip" : "client_ip_unavailable",
      });
    },
  );

  it("uses constant-time signature verification for a valid cookie", async () => {
    const verifySpy = vi.spyOn(globalThis.crypto.subtle, "verify");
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

    expect(result.reusedExisting).toBe(true);
    expect(verifySpy).toHaveBeenCalledOnce();
    verifySpy.mockRestore();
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

  it("rejects a tampered device cookie with constant-time verification and issues a replacement with safe attributes", async () => {
    const verifySpy = vi.spyOn(globalThis.crypto.subtle, "verify");
    const result = await readOrCreateDeviceId({
      cookieHeader:
        `order_device=device-123.${"0".repeat(64)}.1893456000; session=ignored`,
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
    expect(verifySpy).toHaveBeenCalledOnce();
    verifySpy.mockRestore();
  });
});
