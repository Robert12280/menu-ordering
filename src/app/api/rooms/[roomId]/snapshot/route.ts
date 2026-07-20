import { NextResponse } from "next/server";
import { z } from "zod";
import {
  getRoomSnapshot,
  RoomSnapshotError,
} from "@/features/rooms/server/snapshot";

interface RouteContext {
  params: Promise<{ roomId: string }>;
}

const noStoreHeaders = { "Cache-Control": "private, no-store" };

function response(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: noStoreHeaders });
}

function errorResponse(error: unknown) {
  if (error instanceof RoomSnapshotError) {
    const mappings: Partial<
      Record<
        RoomSnapshotError["code"],
        { status: number; responseCode: string }
      >
    > = {
      unauthorized: { status: 401, responseCode: "unauthorized" },
      forbidden: { status: 403, responseCode: "room_membership_required" },
      not_found: { status: 404, responseCode: "room_not_found" },
      expired: { status: 410, responseCode: "room_expired" },
    };
    const mapping = mappings[error.code];
    if (mapping) {
      return response({ error: { code: mapping.responseCode } }, mapping.status);
    }
  }
  return response({ error: { code: "room_snapshot_failed" } }, 500);
}

export async function GET(_request: Request, context: RouteContext) {
  const { roomId } = await context.params;
  if (!z.string().uuid().safeParse(roomId).success) {
    return response({ error: { code: "room_not_found" } }, 404);
  }

  try {
    return response(await getRoomSnapshot(roomId));
  } catch (error) {
    return errorResponse(error);
  }
}
