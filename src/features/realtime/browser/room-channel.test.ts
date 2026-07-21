import { afterEach, describe, expect, it, vi } from "vitest";
import type { RoomSnapshot } from "@/features/rooms/domain/room-snapshot";
import { connectRoomChannel } from "./room-channel";

const ROOM_ID = "10000000-0000-4000-8000-000000000001";
const PARTICIPANT_ID = "20000000-0000-4000-8000-000000000002";

function snapshot(version = 5, status: RoomSnapshot["status"] = "open"): RoomSnapshot {
  return {
    schemaVersion: 1,
    roomId: ROOM_ID,
    version,
    status,
    currentParticipantId: PARTICIPANT_ID,
    categories: [],
    members: [],
    orderLines: [],
    notices: [],
  };
}

function channelHarness(order: string[] = []) {
  const handlers = new Map<string, (payload: unknown) => void>();
  let presence: Record<string, unknown[]> = {};
  const channel = {
    on: vi.fn((type: string, filter: { event: string }, callback: (payload: unknown) => void) => {
      handlers.set(`${type}:${filter.event}`, callback);
      return channel;
    }),
    subscribe: vi.fn((callback: (status: string) => void) => {
      order.push("subscribe");
      callback("SUBSCRIBED");
      return channel;
    }),
    track: vi.fn(async () => "ok"),
    untrack: vi.fn(async () => "ok"),
    presenceState: vi.fn(() => presence),
  };
  const client = {
    channel: vi.fn(() => {
      order.push("channel");
      return channel;
    }),
    removeChannel: vi.fn(async () => "ok"),
  };

  return {
    channel,
    client,
    emit(type: string, event: string, payload: unknown = {}) {
      handlers.get(`${type}:${event}`)?.(payload);
    },
    setPresence(next: Record<string, unknown[]>) {
      presence = next;
    },
  };
}

afterEach(() => {
  vi.useRealTimers();
});

describe("connectRoomChannel", () => {
  it("loads a snapshot, replays pending orders, then subscribes to a private participant channel", async () => {
    const order: string[] = [];
    const harness = channelHarness(order);
    const loadSnapshot = vi.fn(async () => {
      order.push("snapshot");
      return snapshot();
    });
    const replay = vi.fn(async () => {
      order.push("replay");
    });

    await connectRoomChannel({
      roomId: ROOM_ID,
      participantId: PARTICIPANT_ID,
      client: harness.client,
      loadSnapshot,
      replay,
      onSnapshot: vi.fn(),
    });

    expect(order).toEqual(["snapshot", "replay", "channel", "subscribe"]);
    expect(harness.client.channel).toHaveBeenCalledWith(`room:${ROOM_ID}`, {
      config: { private: true, presence: { key: PARTICIPANT_ID } },
    });
    expect(harness.channel.track).toHaveBeenCalledWith({ participantId: PARTICIPANT_ID });
  });

  it("reports joined and left participants from authoritative Presence state", async () => {
    const harness = channelHarness();
    const onPresence = vi.fn();
    await connectRoomChannel({
      roomId: ROOM_ID,
      participantId: PARTICIPANT_ID,
      client: harness.client,
      loadSnapshot: async () => snapshot(),
      replay: async () => undefined,
      onSnapshot: vi.fn(),
      onPresence,
    });

    harness.setPresence({ [PARTICIPANT_ID]: [{}], peer: [{}] });
    harness.emit("presence", "join");
    expect(onPresence).toHaveBeenLastCalledWith([PARTICIPANT_ID, "peer"]);

    harness.setPresence({ [PARTICIPANT_ID]: [{}] });
    harness.emit("presence", "leave");
    expect(onPresence).toHaveBeenLastCalledWith([PARTICIPANT_ID]);
  });

  it("debounces a burst of newer invalidations into one full snapshot load", async () => {
    vi.useFakeTimers();
    const harness = channelHarness();
    const loadSnapshot = vi.fn()
      .mockResolvedValueOnce(snapshot(5))
      .mockResolvedValueOnce(snapshot(8));
    const onSnapshot = vi.fn();
    await connectRoomChannel({
      roomId: ROOM_ID,
      participantId: PARTICIPANT_ID,
      client: harness.client,
      loadSnapshot,
      replay: async () => undefined,
      onSnapshot,
    });

    harness.emit("broadcast", "room_changed", {
      payload: { roomId: ROOM_ID, version: 6, entity: "order", action: "upsert" },
    });
    harness.emit("broadcast", "room_changed", {
      payload: { roomId: ROOM_ID, version: 7, entity: "order", action: "upsert" },
    });
    harness.emit("broadcast", "room_changed", {
      payload: { roomId: ROOM_ID, version: 4, entity: "member", action: "update" },
    });

    await vi.advanceTimersByTimeAsync(99);
    expect(loadSnapshot).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(1);
    expect(loadSnapshot).toHaveBeenCalledTimes(2);
    expect(onSnapshot).toHaveBeenLastCalledWith(snapshot(8));
  });

  it("untracks presence, removes the channel, and cancels a pending refresh", async () => {
    vi.useFakeTimers();
    const harness = channelHarness();
    const loadSnapshot = vi.fn().mockResolvedValue(snapshot());
    const disconnect = await connectRoomChannel({
      roomId: ROOM_ID,
      participantId: PARTICIPANT_ID,
      client: harness.client,
      loadSnapshot,
      replay: async () => undefined,
      onSnapshot: vi.fn(),
    });
    harness.emit("broadcast", "room_changed", {
      payload: { roomId: ROOM_ID, version: 6, entity: "order", action: "delete" },
    });

    await disconnect();
    await vi.advanceTimersByTimeAsync(100);

    expect(harness.channel.untrack).toHaveBeenCalledOnce();
    expect(harness.client.removeChannel).toHaveBeenCalledWith(harness.channel);
    expect(loadSnapshot).toHaveBeenCalledOnce();
  });

  it("discards through replay and stops before subscribing when reconnect finds a locked room", async () => {
    const order: string[] = [];
    const harness = channelHarness(order);
    const onStatus = vi.fn();

    await connectRoomChannel({
      roomId: ROOM_ID,
      participantId: PARTICIPANT_ID,
      client: harness.client,
      loadSnapshot: async () => snapshot(6, "locked"),
      replay: async () => ({
        replayed: [],
        discarded: 1,
        reason: "無法同步：點餐已結束",
      }),
      onSnapshot: vi.fn(),
      onStatus,
    });

    expect(harness.client.channel).not.toHaveBeenCalled();
    expect(onStatus).toHaveBeenLastCalledWith("locked");
  });
});
