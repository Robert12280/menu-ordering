import { createUserScopedSupabaseClient } from "@/lib/supabase/server";

export interface CreatedRoom {
  id: string;
}

export class RoomCreationError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "RoomCreationError";
  }
}

export async function createRoom(): Promise<CreatedRoom> {
  const supabase = await createUserScopedSupabaseClient();
  const { data: sessionData, error: sessionError } =
    await supabase.auth.getSession();

  if (sessionError) {
    throw new RoomCreationError("Unable to read the host session", {
      cause: sessionError,
    });
  }

  if (!sessionData.session) {
    const { error: signInError } = await supabase.auth.signInAnonymously();
    if (signInError) {
      throw new RoomCreationError("Unable to start an anonymous host session", {
        cause: signInError,
      });
    }
  }

  const { data: roomId, error: createError } =
    await supabase.rpc("create_room");

  if (createError || !roomId) {
    throw new RoomCreationError("Unable to create a room", {
      cause: createError ?? undefined,
    });
  }

  return { id: roomId };
}
