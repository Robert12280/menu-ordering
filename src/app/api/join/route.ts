import { NextResponse } from "next/server";
import { z } from "zod";
import {
  joinRoom,
  JoinRoomError,
  type JoinRoomErrorCode,
} from "@/features/participants/server/join-room";
import {
  assertMutationMetadata,
  MutationGuardError,
  mutationGuardResponse,
  readLimitedJson,
  SMALL_MUTATION_MAX_BYTES,
} from "@/lib/http/mutation-guard";
import { readServerEnv } from "@/lib/env/server";
import {
  RateLimitExceededError,
  consumeRateLimit,
} from "@/lib/security/rate-limit";
import {
  readOrCreateDeviceId,
  requestKey,
  resolveClientIp,
} from "@/lib/security/request-identity";

const normalizedRoomCodePattern = /^[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{6}$/u;
const inviteTokenPattern = /^[0-9a-f]{32}$/u;

const nickname = z.string().max(512);
const roomCode = z.string().max(32).refine((value) =>
  normalizedRoomCodePattern.test(
    value.trim().normalize("NFKC").toUpperCase(),
  ),
);
const inviteToken = z.string().max(128).regex(inviteTokenPattern);
const joinInput = z.union([
  z.object({ nickname, roomCode }).strict(),
  z.object({ nickname, inviteToken }).strict(),
]);

const errorStatuses: Record<JoinRoomErrorCode, number> = {
  invalid_nickname: 400,
  invalid_join_request: 400,
  auth_failed: 401,
  room_unavailable: 404,
  invalid_credential: 404,
  nickname_taken: 409,
  room_full: 429,
  join_failed: 500,
};

class ShortCodeRateLimitError extends RateLimitExceededError {
  constructor(
    retryAfterSeconds: number,
    readonly deviceCookie: string | null,
  ) {
    super("join-failure", retryAfterSeconds);
    this.name = "ShortCodeRateLimitError";
  }
}

async function enforceShortCodeFailureRateLimit(request: Request) {
  const env = readServerEnv();
  const device = await readOrCreateDeviceId({
    cookieHeader: request.headers.get("cookie"),
    secret: env.RATE_LIMIT_HMAC_SECRET,
    isProduction: (env.NODE_ENV ?? "development") === "production",
  });
  const ipAddress = await resolveClientIp(request, {
    environment: env.NODE_ENV ?? "development",
  });

  try {
    await consumeRateLimit({
      scope: "join-failure:ip",
      key: await requestKey(ipAddress, env.RATE_LIMIT_HMAC_SECRET),
      limit: 10,
      windowSeconds: 600,
    });
    await consumeRateLimit({
      scope: "join-failure:device",
      key: await requestKey(device.deviceId, env.RATE_LIMIT_HMAC_SECRET),
      limit: 5,
      windowSeconds: 600,
    });
  } catch (error) {
    if (error instanceof RateLimitExceededError) {
      throw new ShortCodeRateLimitError(
        error.retryAfterSeconds,
        device.setCookie,
      );
    }
    throw error;
  }

  return {
    deviceCookie: device.setCookie,
  };
}

export async function POST(request: Request) {
  try {
    assertMutationMetadata(request, SMALL_MUTATION_MAX_BYTES);
    const parsed = joinInput.safeParse(
      await readLimitedJson(request, SMALL_MUTATION_MAX_BYTES),
    );
    if (!parsed.success) {
      return NextResponse.json(
        { error: { code: "invalid_join_request" } },
        { status: 400 },
      );
    }

    return NextResponse.json(await joinRoom(parsed.data));
  } catch (error) {
    if (error instanceof MutationGuardError) {
      return mutationGuardResponse(error);
    }
    if (error instanceof JoinRoomError) {
      if (error.code === "room_unavailable") {
        try {
          const { deviceCookie } = await enforceShortCodeFailureRateLimit(request);
          return NextResponse.json(
            { error: { code: error.code } },
            {
              status: errorStatuses[error.code],
              headers: deviceCookie ? { "Set-Cookie": deviceCookie } : undefined,
            },
          );
        } catch (limitError) {
          if (limitError instanceof ShortCodeRateLimitError) {
            return NextResponse.json(
              { error: { code: "rate_limited" } },
              {
                status: 429,
                headers: {
                  "Retry-After": String(limitError.retryAfterSeconds),
                  ...(limitError.deviceCookie
                    ? { "Set-Cookie": limitError.deviceCookie }
                    : {}),
                },
              },
            );
          }
          throw limitError;
        }
      }

      return NextResponse.json(
        { error: { code: error.code } },
        { status: errorStatuses[error.code] },
      );
    }
    return NextResponse.json(
      { error: { code: "join_failed" } },
      { status: 500 },
    );
  }
}
