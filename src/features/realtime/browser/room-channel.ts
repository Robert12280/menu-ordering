"use client";

import type { RoomSnapshot } from "@/features/rooms/domain/room-snapshot";
import { getBrowserSupabaseClient } from "@/lib/supabase/browser";

export type RoomSyncStatus = "syncing" | "online" | "offline" | "locked";

interface RoomChannelLike {
  on(
    type: string,
    filter: { event: string },
    callback: (payload: unknown) => void,
  ): RoomChannelLike;
  subscribe(callback: (status: string) => void): RoomChannelLike;
  track(payload: { participantId: string }): Promise<unknown>;
  untrack(): Promise<unknown>;
  presenceState(): Record<string, unknown[]>;
}

export interface RoomRealtimeClient {
  channel(
    topic: string,
    options: { config: { private: true; presence: { key: string } } },
  ): RoomChannelLike;
  removeChannel(channel: RoomChannelLike): Promise<unknown>;
}

interface BroadcastEnvelope {
  payload: {
    roomId: string;
    version: number;
    entity: string;
    action: string;
  };
}

export interface ConnectRoomChannelOptions {
  roomId: string;
  participantId: string;
  loadSnapshot: () => Promise<RoomSnapshot>;
  replay: (snapshot: RoomSnapshot) => Promise<unknown>;
  onSnapshot: (snapshot: RoomSnapshot) => void;
  onPresence?: (participantIds: string[]) => void;
  onStatus?: (status: RoomSyncStatus) => void;
  client?: RoomRealtimeClient;
  debounceMs?: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function readBroadcastEnvelope(value: unknown): BroadcastEnvelope | null {
  if (!isRecord(value) || !isRecord(value.payload)) return null;
  const payload = value.payload;
  if (
    typeof payload.roomId !== "string" ||
    typeof payload.version !== "number" ||
    !Number.isSafeInteger(payload.version) ||
    typeof payload.entity !== "string" ||
    typeof payload.action !== "string"
  ) {
    return null;
  }
  return { payload: payload as BroadcastEnvelope["payload"] };
}

export async function connectRoomChannel({
  roomId,
  participantId,
  loadSnapshot,
  replay,
  onSnapshot,
  onPresence,
  onStatus,
  client = getBrowserSupabaseClient() as unknown as RoomRealtimeClient,
  debounceMs = 100,
}: ConnectRoomChannelOptions): Promise<() => Promise<void>> {
  let active = true;
  let refreshTimer: ReturnType<typeof setTimeout> | undefined;
  let currentVersion = -1;

  onStatus?.("syncing");
  const initialSnapshot = await loadSnapshot();
  if (!active) return async () => undefined;
  currentVersion = initialSnapshot.version;
  onSnapshot(initialSnapshot);
  const replayResult = await replay(initialSnapshot);

  if (
    initialSnapshot.status !== "open" ||
    (isRecord(replayResult) && replayResult.reason === "無法同步：點餐已結束")
  ) {
    onStatus?.("locked");
    return async () => {
      active = false;
    };
  }

  const channel = client.channel(`room:${roomId}`, {
    config: { private: true, presence: { key: participantId } },
  });

  const publishPresence = () => {
    const participantIds = Object.entries(channel.presenceState())
      .filter(([, presences]) => presences.length > 0)
      .map(([key]) => key);
    onPresence?.(participantIds);
  };

  const refreshSnapshot = async () => {
    if (!active) return;
    try {
      const nextSnapshot = await loadSnapshot();
      if (!active) return;
      currentVersion = Math.max(currentVersion, nextSnapshot.version);
      onSnapshot(nextSnapshot);
    } catch {
      if (active) onStatus?.("offline");
    }
  };

  channel
    .on("broadcast", { event: "room_changed" }, (value) => {
      const envelope = readBroadcastEnvelope(value);
      if (
        !envelope ||
        envelope.payload.roomId !== roomId ||
        envelope.payload.version <= currentVersion
      ) {
        return;
      }
      if (refreshTimer) clearTimeout(refreshTimer);
      refreshTimer = setTimeout(() => {
        refreshTimer = undefined;
        void refreshSnapshot();
      }, debounceMs);
    })
    .on("presence", { event: "sync" }, publishPresence)
    .on("presence", { event: "join" }, publishPresence)
    .on("presence", { event: "leave" }, publishPresence)
    .subscribe((status) => {
      if (!active) return;
      if (status === "SUBSCRIBED") {
        void channel
          .track({ participantId })
          .then(() => onStatus?.("online"))
          .catch(() => onStatus?.("offline"));
        return;
      }
      if (
        status === "CHANNEL_ERROR" ||
        status === "TIMED_OUT" ||
        status === "CLOSED"
      ) {
        onStatus?.("offline");
      }
    });

  return async () => {
    if (!active) return;
    active = false;
    if (refreshTimer) clearTimeout(refreshTimer);
    await channel.untrack().catch(() => undefined);
    await client.removeChannel(channel).catch(() => undefined);
  };
}
