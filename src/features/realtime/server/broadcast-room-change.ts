import { createServiceRoleSupabaseClient } from "@/lib/supabase/server";

export interface RoomChangeBroadcast {
  roomId: string;
  version: number;
  entity: "member" | "menu" | "order" | "room";
  action: "joined" | "corrected" | "upserted" | "deleted" | "locked";
}

export type RoomChangeBroadcaster = (
  event: RoomChangeBroadcast,
) => Promise<void>;

export async function broadcastRoomChange(
  event: RoomChangeBroadcast,
): Promise<void> {
  const supabase = createServiceRoleSupabaseClient();
  const channel = supabase.channel(`room:${event.roomId}`, {
    config: { private: true },
  });

  try {
    const result = await channel.httpSend("room_changed", event);
    if (!result.success) throw new Error("realtime broadcast failed");
  } finally {
    await supabase.removeChannel(channel);
  }
}
