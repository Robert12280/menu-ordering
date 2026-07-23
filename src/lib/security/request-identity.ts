import { isIP } from "node:net";

const DEVICE_COOKIE_NAME = "order_device";
const DEVICE_COOKIE_LIFETIME_SECONDS = 24 * 60 * 60;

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
  throw new Error("invalid_ip_address");
}

export async function resolveClientIp(
  request: Pick<Request, "headers">,
  options: {
    environment: "development" | "test" | "production";
    socketAddress?: string | null;
  },
) {
  const candidate =
    options.environment === "production"
      ? request.headers.get("x-vercel-forwarded-for")
      : options.socketAddress;
  if (!candidate) {
    throw new Error("client_ip_unavailable");
  }
  return normalizeIpAddress(candidate);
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

export async function createDeviceCookie(options: {
  secret: string;
  isProduction: boolean;
  now?: Date;
  deviceId?: string;
}) {
  const now = options.now ?? new Date();
  const deviceId = options.deviceId ?? crypto.randomUUID();
  const expiresAt = Math.floor(now.getTime() / 1000) + DEVICE_COOKIE_LIFETIME_SECONDS;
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
      const expected = await signDeviceValue(deviceId, expiresAt, options.secret);
      if (expected === signature) {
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
