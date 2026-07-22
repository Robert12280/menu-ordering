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
    options: {
      config: { private: true; presence?: { key: string } };
    },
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
  loadSnapshot: (signal?: AbortSignal) => Promise<RoomSnapshot>;
  replay: (snapshot: RoomSnapshot, signal?: AbortSignal) => Promise<unknown>;
  onSnapshot: (snapshot: RoomSnapshot) => void;
  onPresence?: (participantIds: string[]) => void;
  onStatus?: (status: RoomSyncStatus) => void;
  client?: RoomRealtimeClient;
  debounceMs?: number;
  signal?: AbortSignal;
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
  signal,
}: ConnectRoomChannelOptions): Promise<() => Promise<void>> {
  let active = true;
  let refreshTimer: ReturnType<typeof setTimeout> | undefined;
  let currentVersion = -1;
  const presenceChannels = new Map<string, RoomChannelLike>();
  const onlineParticipantIds = new Set<string>();
  let knownParticipantIds = new Set([participantId]);
  const realtime: {
    broadcastChannel?: RoomChannelLike;
    roomReady: boolean;
    settlePresence?: () => Promise<void>;
    syncPresenceChannels?: (participantIds: Set<string>) => void;
  } = { roomReady: false };
  let operationTail = Promise.resolve();
  let recoveryInFlight: Promise<boolean> | undefined;
  let refreshInFlight: Promise<void> | undefined;
  let refreshQueued = false;
  let reconnectInFlight: Promise<void> | undefined;
  let initialSubscriptionInFlight: Promise<void> | undefined;
  let firstSubscription = true;

  const isActive = () => active && signal?.aborted !== true;

  const disconnect = async () => {
    if (!active) return;
    active = false;
    signal?.removeEventListener("abort", abort);
    if (refreshTimer) clearTimeout(refreshTimer);
    const ownPresenceChannel = presenceChannels.get(participantId);
    if (ownPresenceChannel) {
      await ownPresenceChannel.untrack().catch(() => undefined);
    }
    const channels = [realtime.broadcastChannel, ...presenceChannels.values()].filter(
      (channel): channel is RoomChannelLike => channel !== undefined,
    );
    await Promise.all(
      channels.map((channel) => client.removeChannel(channel).catch(() => undefined)),
    );
  };

  const abort = () => {
    void disconnect();
  };
  signal?.addEventListener("abort", abort, { once: true });

  const serialize = <T,>(operation: () => Promise<T>) => {
    const result = operationTail.then(operation, operation);
    operationTail = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  };

  const loadAndApplySnapshot = async () => {
    if (!isActive()) return null;
    const nextSnapshot = await loadSnapshot(signal);
    if (!isActive()) return null;
    if (nextSnapshot.version >= currentVersion) {
      currentVersion = nextSnapshot.version;
      knownParticipantIds = new Set(nextSnapshot.members.map((member) => member.id));
      knownParticipantIds.add(participantId);
      onSnapshot(nextSnapshot);
      realtime.syncPresenceChannels?.(knownParticipantIds);
    }
    return nextSnapshot;
  };

  const recover = async () => {
    if (!isActive()) return false;
    onStatus?.("syncing");
    const beforeReplay = await loadAndApplySnapshot();
    if (!beforeReplay || !isActive()) return false;

    const replayResult = await replay(beforeReplay, signal);
    if (!isActive()) return false;

    const afterReplay = await loadAndApplySnapshot();
    if (!afterReplay || !isActive()) return false;
    if (
      beforeReplay.status !== "open" ||
      afterReplay.status !== "open" ||
      (isRecord(replayResult) && replayResult.reason === "無法同步：點餐已結束")
    ) {
      onStatus?.("locked");
      return false;
    }
    return true;
  };

  const runRecovery = () => {
    if (recoveryInFlight) return recoveryInFlight;
    const pending = serialize(recover);
    recoveryInFlight = pending;
    const clear = () => {
      if (recoveryInFlight === pending) recoveryInFlight = undefined;
    };
    void pending.then(clear, clear);
    return pending;
  };

  const runRefresh = () => {
    if (refreshInFlight) {
      refreshQueued = true;
      return refreshInFlight;
    }
    const pending = serialize(async () => {
      if (!isActive()) return;
      try {
        await loadAndApplySnapshot();
      } catch {
        if (isActive()) onStatus?.("offline");
      }
    });
    refreshInFlight = pending;
    const settle = () => {
      if (refreshInFlight !== pending) return;
      refreshInFlight = undefined;
      if (refreshQueued && isActive()) {
        refreshQueued = false;
        void runRefresh();
      }
    };
    void pending.then(settle, settle);
    return pending;
  };

  let recovered: boolean;
  try {
    recovered = await runRecovery();
  } catch (error) {
    if (!isActive()) return disconnect;
    throw error;
  }
  if (!recovered || !isActive()) return disconnect;

  const publishPresence = (
    presenceParticipantId: string,
    channel: RoomChannelLike,
  ) => {
    if (!isActive()) return;
    const online = Object.values(channel.presenceState())
      .some((presences) => presences.length > 0);
    if (online) onlineParticipantIds.add(presenceParticipantId);
    else onlineParticipantIds.delete(presenceParticipantId);
    onPresence?.(
      [...onlineParticipantIds].filter((id) => knownParticipantIds.has(id)),
    );
  };

  realtime.syncPresenceChannels = (participantIds) => {
    for (const presenceParticipantId of participantIds) {
      if (presenceChannels.has(presenceParticipantId)) continue;
      const channel = client.channel(
        `room:${roomId}:participant:${presenceParticipantId}`,
        { config: { private: true, presence: { key: participantId } } },
      );
      presenceChannels.set(presenceParticipantId, channel);
      const publish = () => publishPresence(presenceParticipantId, channel);
      channel
        .on("presence", { event: "sync" }, publish)
        .on("presence", { event: "join" }, publish)
        .on("presence", { event: "leave" }, publish)
        .subscribe((status) => {
          if (!isActive() || presenceParticipantId !== participantId) return;
          if (status === "SUBSCRIBED") {
            if (realtime.roomReady) void realtime.settlePresence?.();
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
    }
  };
  realtime.syncPresenceChannels(knownParticipantIds);

  const settleSubscription = async () => {
    if (!isActive()) return;
    try {
      const ownPresenceChannel = presenceChannels.get(participantId);
      if (!ownPresenceChannel) throw new Error("presence channel unavailable");
      await ownPresenceChannel.track({ participantId });
      if (isActive()) onStatus?.("online");
    } catch {
      if (isActive()) onStatus?.("offline");
    }
  };
  realtime.settlePresence = settleSubscription;

  const recoverAndSettle = () => {
    if (reconnectInFlight) return reconnectInFlight;
    const pending = (async () => {
      const ready = await runRecovery();
      realtime.roomReady = ready;
      if (ready) await settleSubscription();
    })().catch(() => {
      if (isActive()) onStatus?.("offline");
    });
    reconnectInFlight = pending;
    void pending.then(() => {
      if (reconnectInFlight === pending) reconnectInFlight = undefined;
    });
    return pending;
  };

  const closeInitialGapAndSettle = () => {
    if (initialSubscriptionInFlight) return initialSubscriptionInFlight;
    const pending = serialize(async () => {
      if (!isActive()) return;
      try {
        const latest = await loadAndApplySnapshot();
        if (!latest || !isActive()) return;
        if (latest.status !== "open") {
          realtime.roomReady = false;
          onStatus?.("locked");
          return;
        }
        realtime.roomReady = true;
        await settleSubscription();
      } catch {
        if (isActive()) onStatus?.("offline");
      }
    });
    initialSubscriptionInFlight = pending;
    void pending.then(() => {
      if (initialSubscriptionInFlight === pending) {
        initialSubscriptionInFlight = undefined;
      }
    });
    return pending;
  };

  realtime.broadcastChannel = client.channel(`room:${roomId}`, {
    config: { private: true },
  });
  realtime.broadcastChannel
    .on("broadcast", { event: "room_changed" }, (value) => {
      const envelope = readBroadcastEnvelope(value);
      if (
        !isActive() ||
        !envelope ||
        envelope.payload.roomId !== roomId ||
        envelope.payload.version <= currentVersion
      ) {
        return;
      }
      if (refreshTimer) clearTimeout(refreshTimer);
      refreshTimer = setTimeout(() => {
        refreshTimer = undefined;
        void runRefresh();
      }, debounceMs);
    })
    .subscribe((status) => {
      if (!isActive()) return;
      if (status === "SUBSCRIBED") {
        if (firstSubscription) {
          firstSubscription = false;
          void closeInitialGapAndSettle();
        } else {
          void recoverAndSettle();
        }
        return;
      }
      if (
        status === "CHANNEL_ERROR" ||
        status === "TIMED_OUT" ||
        status === "CLOSED"
      ) {
        realtime.roomReady = false;
        onStatus?.("offline");
      }
    });

  return disconnect;
}
