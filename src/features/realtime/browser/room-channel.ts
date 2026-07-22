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
  const connection: { channel?: RoomChannelLike } = {};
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
    const connectedChannel = connection.channel;
    if (!connectedChannel) return;
    await connectedChannel.untrack().catch(() => undefined);
    await client.removeChannel(connectedChannel).catch(() => undefined);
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
      onSnapshot(nextSnapshot);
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

  const connectedChannel = client.channel(`room:${roomId}`, {
    config: { private: true, presence: { key: participantId } },
  });
  connection.channel = connectedChannel;

  const publishPresence = () => {
    if (!isActive()) return;
    const participantIds = Object.entries(connectedChannel.presenceState())
      .filter(([, presences]) => presences.length > 0)
      .map(([key]) => key);
    onPresence?.(participantIds);
  };

  const settleSubscription = async () => {
    if (!isActive()) return;
    try {
      await connectedChannel.track({ participantId });
      if (isActive()) onStatus?.("online");
    } catch {
      if (isActive()) onStatus?.("offline");
    }
  };

  const recoverAndSettle = () => {
    if (reconnectInFlight) return reconnectInFlight;
    const pending = (async () => {
      const ready = await runRecovery();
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
          onStatus?.("locked");
          return;
        }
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

  connectedChannel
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
    .on("presence", { event: "sync" }, publishPresence)
    .on("presence", { event: "join" }, publishPresence)
    .on("presence", { event: "leave" }, publishPresence)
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
        onStatus?.("offline");
      }
    });

  return disconnect;
}
