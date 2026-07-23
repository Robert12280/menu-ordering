import { NextResponse } from "next/server";
import {
  createRoom,
  ensureAnonymousHostSession,
  RoomRateLimitError,
} from "@/features/rooms/server/rooms";
import { readServerEnv } from "@/lib/env/server";
import { requestKey, resolveClientIp } from "@/lib/security/request-identity";

export async function POST(request: Request) {
  try {
    const env = readServerEnv();
    const { client, userId } = await ensureAnonymousHostSession();
    const ipAddress = await resolveClientIp(request, {
      environment: env.NODE_ENV ?? "development",
    });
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
    return NextResponse.json(
      { error: { code: "room_creation_failed" } },
      { status: 500 },
    );
  }
}
