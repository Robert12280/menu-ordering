import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import {
  toOwnedRoomSummary,
  type OwnedRoomRow,
  type OwnedRoomSummary,
} from "@/features/rooms/domain/owned-room";
import { createUserScopedSupabaseClient } from "@/lib/supabase/server";
import type { Database } from "@/types/database";

type OwnedRoomClient = SupabaseClient<Database>;
const ROOM_COLUMNS =
  "id, code, status, created_at, last_activity_at, expires_at" as const;

export class OwnedRoomAccessError extends Error {
  constructor(readonly code: "not_found" | "query_failed") {
    super(code);
    this.name = "OwnedRoomAccessError";
  }
}

export async function listOwnedRooms(options: {
  client?: OwnedRoomClient;
  now?: Date;
} = {}): Promise<OwnedRoomSummary[]> {
  const client = options.client ?? await createUserScopedSupabaseClient();
  const now = options.now ?? new Date();
  const { data, error } = await client
    .from("rooms")
    .select(ROOM_COLUMNS)
    .neq("status", "expired")
    .gt("expires_at", now.toISOString())
    .order("last_activity_at", { ascending: false })
    .order("created_at", { ascending: false })
    .order("id", { ascending: false });
  if (error) throw new OwnedRoomAccessError("query_failed");
  return ((data ?? []) as OwnedRoomRow[]).map(toOwnedRoomSummary);
}

export async function getOwnedRoom(
  roomId: string,
  options: { client?: OwnedRoomClient } = {},
): Promise<OwnedRoomSummary> {
  if (!z.string().uuid().safeParse(roomId).success) {
    throw new OwnedRoomAccessError("not_found");
  }
  const client = options.client ?? await createUserScopedSupabaseClient();
  const { data, error } = await client
    .from("rooms")
    .select(ROOM_COLUMNS)
    .eq("id", roomId)
    .maybeSingle();
  if (error) throw new OwnedRoomAccessError("query_failed");
  if (!data) throw new OwnedRoomAccessError("not_found");
  return toOwnedRoomSummary(data as OwnedRoomRow);
}
