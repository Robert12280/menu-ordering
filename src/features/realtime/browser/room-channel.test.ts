import { afterEach, describe, expect, it, vi } from "vitest";
import type { RoomSnapshot } from "@/features/rooms/domain/room-snapshot";
import { connectRoomChannel } from "./room-channel";

const ROOM_ID = "10000000-0000-4000-8000-000000000001";
const PARTICIPANT_ID = "20000000-0000-4000-8000-000000000002";
const PEER_ID = "30000000-0000-4000-8000-000000000003";

function snapshot(
  version = 5,
  status: RoomSnapshot["status"] = "open",
  memberIds = [PARTICIPANT_ID],
): RoomSnapshot {
  return {
    schemaVersion: 1,
    roomId: ROOM_ID,
    version,
    status,
    currentParticipantId: PARTICIPANT_ID,
    categories: [],
    members: memberIds.map((id) => ({
      id,
      nickname: id === PARTICIPANT_ID ? "我" : "同伴",
      role: id === PARTICIPANT_ID ? "host" : "guest",
      online: false,
    })),
    orderLines: [],
    notices: [],
  };
}

function channelHarness(order: string[] = []) {
  const channels = new Map<string, ReturnType<typeof makeChannel>>();

  function makeChannel(topic: string) {
    const handlers = new Map<string, (payload: unknown) => void>();
    let statusHandler: ((status: string) => void) | undefined;
    let presence: Record<string, unknown[]> = {};
    const channel = {
      topic,
      on: vi.fn((type: string, filter: { event: string }, callback: (payload: unknown) => void) => {
        handlers.set(`${type}:${filter.event}`, callback);
        return channel;
      }),
      subscribe: vi.fn((callback: (status: string) => void) => {
        order.push(`subscribe:${topic}`);
        statusHandler = callback;
        callback("SUBSCRIBED");
        return channel;
      }),
      track: vi.fn(async () => "ok"),
      untrack: vi.fn(async () => "ok"),
      presenceState: vi.fn(() => presence),
      emit(type: string, event: string, payload: unknown = {}) {
        handlers.get(`${type}:${event}`)?.(payload);
      },
      emitStatus(status: string) {
        statusHandler?.(status);
      },
      setPresence(next: Record<string, unknown[]>) {
        presence = next;
      },
    };
    return channel;
  }

  const channelFor = (topic: string) => {
    let channel = channels.get(topic);
    if (!channel) {
      channel = makeChannel(topic);
      channels.set(topic, channel);
    }
    return channel;
  };
  const client = {
    channel: vi.fn((topic: string) => {
      order.push(`channel:${topic}`);
      return channelFor(topic);
    }),
    removeChannel: vi.fn(async () => "ok"),
  };

  return {
    client,
    channels,
    channelFor,
    broadcast: () => channelFor(`room:${ROOM_ID}`),
    presence: (id: string) => channelFor(`room:${ROOM_ID}:participant:${id}`),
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
    const ownPresence = harness.presence(PARTICIPANT_ID);

    await connectRoomChannel({
      roomId: ROOM_ID,
      participantId: PARTICIPANT_ID,
      client: harness.client,
      loadSnapshot,
      replay,
      onSnapshot: vi.fn(),
    });
    await vi.waitFor(() => expect(ownPresence.track).toHaveBeenCalledOnce());

    expect(order.slice(0, 3)).toEqual(["snapshot", "replay", "snapshot"]);
    expect(harness.client.channel).toHaveBeenCalledWith(`room:${ROOM_ID}`, {
      config: { private: true },
    });
    expect(harness.client.channel).toHaveBeenCalledWith(
      `room:${ROOM_ID}:participant:${PARTICIPANT_ID}`,
      { config: { private: true, presence: { key: PARTICIPANT_ID } } },
    );
    expect(ownPresence.track).toHaveBeenCalledWith({ participantId: PARTICIPANT_ID });
  });

  it("subscribes to a newly discovered member participant Presence topic", async () => {
    vi.useFakeTimers();
    const harness = channelHarness();
    const loadSnapshot = vi.fn()
      .mockResolvedValueOnce(snapshot(5))
      .mockResolvedValueOnce(snapshot(5))
      .mockResolvedValueOnce(snapshot(5))
      .mockResolvedValueOnce(snapshot(6, "open", [PARTICIPANT_ID, PEER_ID]));

    await connectRoomChannel({
      roomId: ROOM_ID,
      participantId: PARTICIPANT_ID,
      client: harness.client,
      loadSnapshot,
      replay: async () => undefined,
      onSnapshot: vi.fn(),
    });
    harness.broadcast().emit("broadcast", "room_changed", {
      payload: { roomId: ROOM_ID, version: 6, entity: "member", action: "joined" },
    });
    await vi.advanceTimersByTimeAsync(100);

    expect(harness.client.channel).toHaveBeenCalledWith(
      `room:${ROOM_ID}:participant:${PEER_ID}`,
      { config: { private: true, presence: { key: PARTICIPANT_ID } } },
    );
    expect(harness.presence(PEER_ID).track).not.toHaveBeenCalled();
  });

  it("applies a fresh trusted snapshot after replay and before subscription settles", async () => {
    const order: string[] = [];
    const harness = channelHarness(order);
    const onSnapshot = vi.fn((value: RoomSnapshot) => order.push(`apply:${value.version}`));
    const loadSnapshot = vi.fn()
      .mockImplementationOnce(async () => {
        order.push("snapshot:5");
        return snapshot(5);
      })
      .mockImplementationOnce(async () => {
        order.push("snapshot:6");
        return snapshot(6);
      });

    await connectRoomChannel({
      roomId: ROOM_ID,
      participantId: PARTICIPANT_ID,
      client: harness.client,
      loadSnapshot,
      replay: async () => {
        order.push("replay");
      },
      onSnapshot,
    });

    expect(order.slice(0, 5)).toEqual([
      "snapshot:5",
      "apply:5",
      "replay",
      "snapshot:6",
      "apply:6",
    ]);
  });

  it("closes the event gap with an authoritative snapshot after the first subscription", async () => {
    const order: string[] = [];
    const harness = channelHarness(order);
    harness.presence(PARTICIPANT_ID).track.mockImplementation(async () => {
      order.push("track");
      return "ok";
    });
    const loadSnapshot = vi.fn()
      .mockImplementationOnce(async () => {
        order.push("snapshot:5");
        return snapshot(5);
      })
      .mockImplementationOnce(async () => {
        order.push("snapshot:5");
        return snapshot(5);
      })
      .mockImplementationOnce(async () => {
        order.push("snapshot:6");
        return snapshot(6);
      });

    await connectRoomChannel({
      roomId: ROOM_ID,
      participantId: PARTICIPANT_ID,
      client: harness.client,
      loadSnapshot,
      replay: async () => {
        order.push("replay");
      },
      onSnapshot: (value) => order.push(`apply:${value.version}`),
    });
    await vi.waitFor(() => expect(harness.presence(PARTICIPANT_ID).track).toHaveBeenCalledOnce());

    expect(order.filter((entry) => !entry.startsWith("channel:")
      && !entry.startsWith("subscribe:"))).toEqual([
      "snapshot:5",
      "apply:5",
      "replay",
      "snapshot:5",
      "apply:5",
      "snapshot:6",
      "apply:6",
      "track",
    ]);
  });

  it("applies the final snapshot before reporting a partial replay lock", async () => {
    const order: string[] = [];
    const harness = channelHarness(order);
    const onSnapshot = vi.fn((value: RoomSnapshot) => order.push(`apply:${value.version}`));
    const onStatus = vi.fn((status: string) => order.push(`status:${status}`));
    const loadSnapshot = vi.fn()
      .mockImplementationOnce(async () => {
        order.push("snapshot:5");
        return snapshot(5);
      })
      .mockImplementationOnce(async () => {
        order.push("snapshot:6");
        return snapshot(6, "locked");
      });

    await connectRoomChannel({
      roomId: ROOM_ID,
      participantId: PARTICIPANT_ID,
      client: harness.client,
      loadSnapshot,
      replay: async () => {
        order.push("replay");
        return {
          replayed: [{ id: "line-first" }],
          discarded: 1,
          reason: "無法同步：點餐已結束",
        };
      },
      onSnapshot,
      onStatus,
    });

    expect(order).toEqual([
      "status:syncing",
      "snapshot:5",
      "apply:5",
      "replay",
      "snapshot:6",
      "apply:6",
      "status:locked",
    ]);
    expect(harness.client.channel).not.toHaveBeenCalled();
  });

  it("runs one full recovery before settling a same-channel re-subscription", async () => {
    const order: string[] = [];
    const harness = channelHarness(order);
    const loadSnapshot = vi.fn(async () => {
      order.push("snapshot");
      return snapshot();
    });
    const replay = vi.fn(async () => {
      order.push("replay");
    });
    const onStatus = vi.fn((status: string) => order.push(`status:${status}`));

    await connectRoomChannel({
      roomId: ROOM_ID,
      participantId: PARTICIPANT_ID,
      client: harness.client,
      loadSnapshot,
      replay,
      onSnapshot: vi.fn(),
      onStatus,
    });
    await vi.waitFor(() => expect(harness.presence(PARTICIPANT_ID).track).toHaveBeenCalledOnce());
    order.length = 0;
    harness.presence(PARTICIPANT_ID).track.mockClear();

    harness.broadcast().emitStatus("CHANNEL_ERROR");
    harness.broadcast().emitStatus("SUBSCRIBED");
    await vi.waitFor(() => expect(harness.presence(PARTICIPANT_ID).track).toHaveBeenCalledOnce());

    expect(order).toEqual([
      "status:offline",
      "status:syncing",
      "snapshot",
      "replay",
      "snapshot",
      "status:online",
    ]);
  });

  it("retracks its own Presence when that channel resubscribes independently", async () => {
    const harness = channelHarness();
    const loadSnapshot = vi.fn().mockResolvedValue(snapshot());
    const onStatus = vi.fn();

    await connectRoomChannel({
      roomId: ROOM_ID,
      participantId: PARTICIPANT_ID,
      client: harness.client,
      loadSnapshot,
      replay: async () => undefined,
      onSnapshot: vi.fn(),
      onStatus,
    });
    const ownPresence = harness.presence(PARTICIPANT_ID);
    await vi.waitFor(() => expect(ownPresence.track).toHaveBeenCalledOnce());
    ownPresence.track.mockClear();
    onStatus.mockClear();

    ownPresence.emitStatus("CHANNEL_ERROR");
    ownPresence.emitStatus("SUBSCRIBED");

    await vi.waitFor(() => expect(ownPresence.track).toHaveBeenCalledOnce());
    expect(onStatus.mock.calls).toEqual([["offline"], ["online"]]);
    expect(loadSnapshot).toHaveBeenCalledTimes(3);
  });

  it("coalesces repeated re-subscriptions while recovery is in flight", async () => {
    const harness = channelHarness();
    let releaseReplay: (() => void) | undefined;
    const replayGate = new Promise<void>((resolve) => {
      releaseReplay = resolve;
    });
    const replay = vi.fn()
      .mockResolvedValueOnce(undefined)
      .mockImplementationOnce(() => replayGate);
    const loadSnapshot = vi.fn().mockResolvedValue(snapshot());

    await connectRoomChannel({
      roomId: ROOM_ID,
      participantId: PARTICIPANT_ID,
      client: harness.client,
      loadSnapshot,
      replay,
      onSnapshot: vi.fn(),
    });
    await vi.waitFor(() => expect(harness.presence(PARTICIPANT_ID).track).toHaveBeenCalledOnce());
    harness.presence(PARTICIPANT_ID).track.mockClear();

    harness.broadcast().emitStatus("SUBSCRIBED");
    harness.broadcast().emitStatus("SUBSCRIBED");
    await vi.waitFor(() => expect(replay).toHaveBeenCalledTimes(2));
    expect(loadSnapshot).toHaveBeenCalledTimes(4);
    releaseReplay?.();
    await vi.waitFor(() => expect(harness.presence(PARTICIPANT_ID).track).toHaveBeenCalledOnce());
    expect(loadSnapshot).toHaveBeenCalledTimes(5);
    expect(replay).toHaveBeenCalledTimes(2);
  });

  it("binds online identity to participant topics and ignores spoofed keys and payloads", async () => {
    const harness = channelHarness();
    const onPresence = vi.fn();
    await connectRoomChannel({
      roomId: ROOM_ID,
      participantId: PARTICIPANT_ID,
      client: harness.client,
      loadSnapshot: async () => snapshot(5, "open", [PARTICIPANT_ID, PEER_ID]),
      replay: async () => undefined,
      onSnapshot: vi.fn(),
      onPresence,
    });

    const ownPresence = harness.presence(PARTICIPANT_ID);
    ownPresence.setPresence({
      [PEER_ID]: [{ participantId: PEER_ID }],
      forged: [{ participantId: PEER_ID }],
    });
    ownPresence.emit("presence", "join");
    expect(onPresence).toHaveBeenLastCalledWith([PARTICIPANT_ID]);

    const peerPresence = harness.presence(PEER_ID);
    peerPresence.setPresence({ forged: [{ participantId: PARTICIPANT_ID }] });
    peerPresence.emit("presence", "join");
    expect(onPresence).toHaveBeenLastCalledWith([PARTICIPANT_ID, PEER_ID]);

    ownPresence.setPresence({});
    ownPresence.emit("presence", "leave");
    expect(onPresence).toHaveBeenLastCalledWith([PEER_ID]);
  });

  it("debounces a burst of newer invalidations into one full snapshot load", async () => {
    vi.useFakeTimers();
    const harness = channelHarness();
    const loadSnapshot = vi.fn()
      .mockResolvedValueOnce(snapshot(5))
      .mockResolvedValueOnce(snapshot(5))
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

    harness.broadcast().emit("broadcast", "room_changed", {
      payload: { roomId: ROOM_ID, version: 6, entity: "order", action: "upsert" },
    });
    harness.broadcast().emit("broadcast", "room_changed", {
      payload: { roomId: ROOM_ID, version: 7, entity: "order", action: "upsert" },
    });
    harness.broadcast().emit("broadcast", "room_changed", {
      payload: { roomId: ROOM_ID, version: 4, entity: "member", action: "update" },
    });

    await vi.advanceTimersByTimeAsync(99);
    expect(loadSnapshot).toHaveBeenCalledTimes(3);
    await vi.advanceTimersByTimeAsync(1);
    expect(loadSnapshot).toHaveBeenCalledTimes(4);
    expect(onSnapshot).toHaveBeenLastCalledWith(snapshot(8));
  });

  it("serializes invalidation refreshes so stale completion cannot overwrite newer data", async () => {
    vi.useFakeTimers();
    const harness = channelHarness();
    let resolveFirstRefresh: ((value: RoomSnapshot) => void) | undefined;
    const firstRefresh = new Promise<RoomSnapshot>((resolve) => {
      resolveFirstRefresh = resolve;
    });
    const loadSnapshot = vi.fn()
      .mockResolvedValueOnce(snapshot(5))
      .mockResolvedValueOnce(snapshot(5))
      .mockResolvedValueOnce(snapshot(5))
      .mockImplementationOnce(() => firstRefresh)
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

    harness.broadcast().emit("broadcast", "room_changed", {
      payload: { roomId: ROOM_ID, version: 6, entity: "order", action: "upsert" },
    });
    await vi.advanceTimersByTimeAsync(100);
    harness.broadcast().emit("broadcast", "room_changed", {
      payload: { roomId: ROOM_ID, version: 8, entity: "order", action: "upsert" },
    });
    await vi.advanceTimersByTimeAsync(100);

    expect(loadSnapshot).toHaveBeenCalledTimes(4);
    resolveFirstRefresh?.(snapshot(6));
    await vi.waitFor(() => expect(loadSnapshot).toHaveBeenCalledTimes(5));
    await vi.waitFor(() => expect(onSnapshot).toHaveBeenLastCalledWith(snapshot(8)));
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
    harness.broadcast().emit("broadcast", "room_changed", {
      payload: { roomId: ROOM_ID, version: 6, entity: "order", action: "delete" },
    });

    await disconnect();
    await vi.advanceTimersByTimeAsync(100);

    expect(harness.presence(PARTICIPANT_ID).untrack).toHaveBeenCalledOnce();
    expect(harness.client.removeChannel).toHaveBeenCalledWith(harness.broadcast());
    expect(harness.client.removeChannel).toHaveBeenCalledWith(
      harness.presence(PARTICIPANT_ID),
    );
    expect(loadSnapshot).toHaveBeenCalledTimes(3);
  });

  it("aborts initial recovery before replay or subscription effects", async () => {
    const harness = channelHarness();
    const controller = new AbortController();
    let resolveSnapshot: ((value: RoomSnapshot) => void) | undefined;
    const pendingSnapshot = new Promise<RoomSnapshot>((resolve) => {
      resolveSnapshot = resolve;
    });
    const onSnapshot = vi.fn();
    const replay = vi.fn();

    const connecting = connectRoomChannel({
      roomId: ROOM_ID,
      participantId: PARTICIPANT_ID,
      client: harness.client,
      signal: controller.signal,
      loadSnapshot: () => pendingSnapshot,
      replay,
      onSnapshot,
    });
    controller.abort();
    resolveSnapshot?.(snapshot());
    await connecting;

    expect(onSnapshot).not.toHaveBeenCalled();
    expect(replay).not.toHaveBeenCalled();
    expect(harness.client.channel).not.toHaveBeenCalled();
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
