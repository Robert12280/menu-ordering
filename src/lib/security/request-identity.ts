import { isIP } from "node:net";

const DEVICE_COOKIE_NAME = "order_device";
const DEVICE_COOKIE_LIFETIME_SECONDS = 24 * 60 * 60;

export class RequestIdentityError extends Error {
  constructor(readonly code: "client_ip_unavailable" | "invalid_client_ip") {
    super(code);
    this.name = "RequestIdentityError";
  }
}

export async function requestKey(value: string, secret: string) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(value),
  );
  return Buffer.from(signature).toString("hex");
}

function hmacKey(secret: string, usages: KeyUsage[]) {
  return crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    usages,
  );
}

export function normalizeIpAddress(value: string) {
  const trimmed = value.trim();
  const mappedIpv4 = trimmed.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/iu);
  if (mappedIpv4) {
    return mappedIpv4[1];
  }
  if (isIP(trimmed) === 4) {
    return trimmed;
  }
  if (isIP(trimmed) === 6) {
    return new URL(`http://[${trimmed}]/`).hostname.slice(1, -1).toLowerCase();
  }
  throw new RequestIdentityError("invalid_client_ip");
}

export async function resolveClientIp(
  trustedHeaderValue: string | null | undefined,
) {
  if (!trustedHeaderValue) {
    throw new RequestIdentityError("client_ip_unavailable");
  }

  for (const token of trustedHeaderValue.split(",")) {
    const trimmed = token.trim();
    if (!trimmed) continue;
    try {
      return normalizeIpAddress(trimmed);
    } catch (error) {
      if (!(error instanceof RequestIdentityError)) {
        throw error;
      }
    }
  }

  throw new RequestIdentityError("invalid_client_ip");
}

function serializeCookie(name: string, value: string, attributes: string[]) {
  return [name + "=" + value, ...attributes].join("; ");
}

function parseCookie(header: string | null | undefined, name: string) {
  if (!header) return null;
  for (const part of header.split(";")) {
    const [candidateName, ...rest] = part.trim().split("=");
    if (candidateName === name) {
      return rest.join("=");
    }
  }
  return null;
}

function cookieAttributes(now: Date, isProduction: boolean) {
  return [
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${DEVICE_COOKIE_LIFETIME_SECONDS}`,
    `Expires=${new Date(
      now.getTime() + DEVICE_COOKIE_LIFETIME_SECONDS * 1000,
    ).toUTCString()}`,
    ...(isProduction ? ["Secure"] : []),
  ];
}

async function signDeviceValue(
  deviceId: string,
  expiresAt: number,
  secret: string,
) {
  return requestKey(`${deviceId}.${expiresAt}`, secret);
}

async function verifyDeviceSignature(options: {
  deviceId: string;
  expiresAt: number;
  secret: string;
  signature: string;
}) {
  const signatureBytes = Buffer.from(options.signature, "hex");
  if (signatureBytes.length === 0) {
    return false;
  }
  const key = await hmacKey(options.secret, ["verify"]);
  return crypto.subtle.verify(
    "HMAC",
    key,
    signatureBytes,
    new TextEncoder().encode(`${options.deviceId}.${options.expiresAt}`),
  );
}

export async function createDeviceCookie(options: {
  secret: string;
  isProduction: boolean;
  now?: Date;
  deviceId?: string;
}) {
  const now = options.now ?? new Date();
  const deviceId = options.deviceId ?? crypto.randomUUID();
  const expiresAt =
    Math.floor(now.getTime() / 1000) + DEVICE_COOKIE_LIFETIME_SECONDS;
  const signature = await signDeviceValue(deviceId, expiresAt, options.secret);
  const cookieValue = `${deviceId}.${signature}.${expiresAt}`;

  return {
    deviceId,
    value: serializeCookie(
      DEVICE_COOKIE_NAME,
      cookieValue,
      cookieAttributes(now, options.isProduction),
    ),
  };
}

export async function readOrCreateDeviceId(options: {
  cookieHeader: string | null | undefined;
  secret: string;
  isProduction: boolean;
  now?: Date;
}) {
  const now = options.now ?? new Date();
  const existing = parseCookie(options.cookieHeader, DEVICE_COOKIE_NAME);
  if (existing) {
    const [deviceId, signature, expiresAtRaw] = existing.split(".");
    const expiresAt = Number.parseInt(expiresAtRaw ?? "", 10);
    if (
      deviceId &&
      signature &&
      Number.isFinite(expiresAt) &&
      expiresAt > Math.floor(now.getTime() / 1000)
    ) {
      const verified = await verifyDeviceSignature({
        deviceId,
        expiresAt,
        secret: options.secret,
        signature,
      });
      if (verified) {
        return { deviceId, reusedExisting: true, setCookie: null };
      }
    }
  }

  const replacement = await createDeviceCookie({
    secret: options.secret,
    isProduction: options.isProduction,
    now,
  });
  return {
    deviceId: replacement.deviceId,
    reusedExisting: false,
    setCookie: replacement.value,
  };
}
