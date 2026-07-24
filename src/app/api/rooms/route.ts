import { NextResponse } from "next/server";
import {
  createRoom,
  ensureAnonymousHostSession,
  RoomRateLimitError,
} from "@/features/rooms/server/rooms";
import { readServerEnv } from "@/lib/env/server";
import {
  assertMutationMetadata,
  MutationGuardError,
  mutationGuardResponse,
} from "@/lib/http/mutation-guard";
import { RequestIdentityError, requestKey } from "@/lib/security/request-identity";
import { resolveServerRequestIp } from "@/lib/security/request-ip.server";

export async function POST(request: Request) {
  try {
    assertMutationMetadata(request, 0);
    const env = readServerEnv();
    const { client, userId } = await ensureAnonymousHostSession();
    const ipAddress = await resolveServerRequestIp(
      request,
      env.NODE_ENV ?? "development",
    );
    const room = await createRoom({
      client,
      ensureSession: false,
      userKeyHash: await requestKey(userId, env.RATE_LIMIT_HMAC_SECRET),
      ipKeyHash: await requestKey(ipAddress, env.RATE_LIMIT_HMAC_SECRET),
    });
    return NextResponse.json({ roomId: room.id }, { status: 201 });
  } catch (error) {
    if (error instanceof RoomRateLimitError) {
      return NextResponse.json(
        { error: { code: "rate_limited" } },
        {
          status: 429,
          headers: { "Retry-After": String(error.retryAfterSeconds) },
        },
      );
    }
    if (error instanceof MutationGuardError) {
      return mutationGuardResponse(error);
    }
    if (error instanceof RequestIdentityError) {
      return NextResponse.json(
        { error: { code: "request_identity_failed" } },
        { status: 500 },
      );
    }
    return NextResponse.json(
      { error: { code: "room_creation_failed" } },
      { status: 500 },
    );
  }
}
