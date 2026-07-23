import {
  parseRoomSnapshotDocument,
  RoomSnapshotError,
} from "@/features/rooms/server/snapshot";
import type { RoomSnapshot } from "@/features/rooms/domain/room-snapshot";
import {
  broadcastRoomChange,
  type RoomChangeBroadcaster,
} from "@/features/realtime/server/broadcast-room-change";
import { safeLogger } from "@/lib/observability/safe-logger";
import { createUserScopedSupabaseClient } from "@/lib/supabase/server";

export type LockRoomErrorCode =
  | "unauthorized"
  | "forbidden"
  | "not_found"
  | "locked"
  | "stale_version"
  | "invalid_snapshot"
  | "lock_failed";

export class LockRoomError extends Error {
  constructor(
    public readonly code: LockRoomErrorCode,
    options?: ErrorOptions,
  ) {
    super(code, options);
    this.name = "LockRoomError";
  }
}

export interface LockRoomInput {
  roomId: string;
  expectedVersion: number;
}

export interface LockedRoomSnapshot extends RoomSnapshot {
  lockedAt: string;
  expiresAt: string;
}

function mapRpcError(error: { code?: string } | null) {
  if (error?.code === "42501") return new LockRoomError("unauthorized");
  if (error?.code === "P2008") return new LockRoomError("forbidden");
  if (error?.code === "P2006") return new LockRoomError("not_found");
  if (error?.code === "P2002") return new LockRoomError("locked");
  if (error?.code === "P2003") return new LockRoomError("stale_version");
  return new LockRoomError("lock_failed");
}

export async function lockRoom(
  input: LockRoomInput,
  dependencies: { broadcast?: RoomChangeBroadcaster } = {},
): Promise<LockedRoomSnapshot> {
  const supabase = await createUserScopedSupabaseClient();
  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError || !userData.user) throw new LockRoomError("unauthorized");

  let result: { data: unknown; error: { code?: string } | null };
  try {
    result = await supabase.rpc("lock_room", {
      p_room_id: input.roomId,
      p_expected_version: input.expectedVersion,
    });
  } catch (error) {
    safeLogger.error("lock_room_failed", {
      roomId: input.roomId,
      errorCode: "lock_failed",
      status: "failed",
    });
    throw new LockRoomError("lock_failed", { cause: error });
  }
  if (result.error) {
    const mapped = mapRpcError(result.error);
    safeLogger.error("lock_room_failed", {
      roomId: input.roomId,
      errorCode: mapped.code,
      status: "failed",
    });
    throw mapped;
  }

  let document;
  try {
    document = parseRoomSnapshotDocument(result.data);
  } catch (error) {
    if (error instanceof RoomSnapshotError) {
      safeLogger.error("lock_room_invalid_snapshot", {
        roomId: input.roomId,
        errorCode: "invalid_snapshot",
        status: "failed",
      });
      throw new LockRoomError("invalid_snapshot", { cause: error });
    }
    throw error;
  }
  if (document.snapshot.status !== "locked" || !document.lockedAt) {
    safeLogger.error("lock_room_invalid_snapshot", {
      roomId: input.roomId,
      errorCode: "invalid_snapshot",
      status: "failed",
    });
    throw new LockRoomError("invalid_snapshot");
  }

  const snapshot = {
    ...document.snapshot,
    lockedAt: document.lockedAt,
    expiresAt: document.expiresAt,
  };
  await (dependencies.broadcast ?? broadcastRoomChange)({
    roomId: input.roomId,
    version: snapshot.version,
    entity: "room",
    action: "locked",
  }).catch(() => undefined);
  return snapshot;
}
