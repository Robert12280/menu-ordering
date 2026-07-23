import type { SupabaseClient } from "@supabase/supabase-js";
import { createUserScopedSupabaseClient } from "@/lib/supabase/server";
import type { Database } from "@/types/database";

export interface CreatedRoom {
  id: string;
}

interface RoomCreateWithLimitRow {
  room_id: string | null;
  retry_after_seconds: number | null;
}

type RoomClient = SupabaseClient<Database>;

export class RoomCreationError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "RoomCreationError";
  }
}

export class RoomRateLimitError extends RoomCreationError {
  constructor(readonly retryAfterSeconds: number) {
    super("Room creation rate limited");
    this.name = "RoomRateLimitError";
  }
}

export async function ensureAnonymousHostSession(
  client?: RoomClient,
): Promise<{ client: RoomClient; userId: string }> {
  const supabase = client ?? (await createUserScopedSupabaseClient());
  const { data: sessionData, error: sessionError } =
    await supabase.auth.getSession();

  if (sessionError) {
    throw new RoomCreationError("Unable to read the host session", {
      cause: sessionError,
    });
  }

  if (!sessionData.session) {
    const { data: signInData, error: signInError } =
      await supabase.auth.signInAnonymously();
    if (signInError || !signInData.user?.id) {
      throw new RoomCreationError("Unable to start an anonymous host session", {
        cause: signInError ?? undefined,
      });
    }
    return { client: supabase, userId: signInData.user.id };
  }

  return { client: supabase, userId: sessionData.session.user.id };
}

export async function createRoom(options: {
  client?: RoomClient;
  ensureSession?: boolean;
  userKeyHash?: string;
  ipKeyHash?: string;
} = {}): Promise<CreatedRoom> {
  let supabase = options.client ?? null;
  if (options.ensureSession !== false) {
    const session = await ensureAnonymousHostSession(supabase ?? undefined);
    supabase = session.client;
  } else if (!supabase) {
    supabase = await createUserScopedSupabaseClient();
  }

  if (options.userKeyHash && options.ipKeyHash) {
    const { data, error } = await supabase.rpc("create_room_with_rate_limit", {
      p_ip_key_hash: options.ipKeyHash,
      p_user_key_hash: options.userKeyHash,
    });

    if (error) {
      throw new RoomCreationError("Unable to create a room", {
        cause: error,
      });
    }

    const row = Array.isArray(data)
      ? (data[0] as RoomCreateWithLimitRow | undefined)
      : undefined;
    if (!row) {
      throw new RoomCreationError("Unable to create a room");
    }
    if (!row.room_id && row.retry_after_seconds) {
      throw new RoomRateLimitError(row.retry_after_seconds);
    }
    if (!row.room_id) {
      throw new RoomCreationError("Unable to create a room");
    }

    return { id: row.room_id };
  }

  const { data: roomId, error: createError } = await supabase.rpc("create_room");

  if (createError || !roomId) {
    throw new RoomCreationError("Unable to create a room", {
      cause: createError ?? undefined,
    });
  }

  return { id: roomId };
}
