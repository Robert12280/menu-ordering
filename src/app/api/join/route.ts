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
  JoinFailureRateLimitExceededError,
  consumeJoinFailureRateLimit,
} from "@/lib/security/rate-limit";
import {
  RequestIdentityError,
  readOrCreateDeviceId,
  requestKey,
} from "@/lib/security/request-identity";
import { resolveServerRequestIp } from "@/lib/security/request-ip.server";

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

class ShortCodeRateLimitError extends JoinFailureRateLimitExceededError {
  constructor(
    retryAfterSeconds: number,
    readonly deviceCookie: string | null,
  ) {
    super(retryAfterSeconds);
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
  const ipAddress = await resolveServerRequestIp(
    request,
    env.NODE_ENV ?? "development",
  );

  try {
    await consumeJoinFailureRateLimit({
      ipKey: await requestKey(ipAddress, env.RATE_LIMIT_HMAC_SECRET),
      deviceKey: await requestKey(device.deviceId, env.RATE_LIMIT_HMAC_SECRET),
    });
  } catch (error) {
    if (error instanceof JoinFailureRateLimitExceededError) {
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

    try {
      return NextResponse.json(await joinRoom(parsed.data));
    } catch (error) {
      if (
        error instanceof JoinRoomError &&
        error.code === "room_unavailable" &&
        "roomCode" in parsed.data
      ) {
        try {
          const { deviceCookie } = await enforceShortCodeFailureRateLimit(request);
          return NextResponse.json(
            { error: { code: "room_unavailable" } },
            {
              status: errorStatuses.room_unavailable,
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
          if (limitError instanceof RequestIdentityError) {
            return NextResponse.json(
              { error: { code: "request_identity_failed" } },
              { status: 500 },
            );
          }
          throw limitError;
        }
      }
      if (error instanceof JoinRoomError) {
        return NextResponse.json(
          { error: { code: error.code } },
          { status: errorStatuses[error.code] },
        );
      }
      throw error;
    }
  } catch (error) {
    if (error instanceof MutationGuardError) {
      return mutationGuardResponse(error);
    }

    return NextResponse.json(
      { error: { code: "join_failed" } },
      { status: 500 },
    );
  }
}
