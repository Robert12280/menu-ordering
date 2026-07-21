import { beforeEach, describe, expect, it, vi } from "vitest";
import type { OrderLineInput } from "@/features/orders/domain/order";
import type { RoomSnapshot } from "@/features/rooms/domain/room-snapshot";
import { OrderOutbox } from "./order-outbox";

const ROOM_ID = "10000000-0000-4000-8000-000000000001";
const PARTICIPANT_ID = "20000000-0000-4000-8000-000000000002";
const STORAGE_KEY = `order-outbox:${ROOM_ID}:${PARTICIPANT_ID}`;

function input(mutationId: string, expectedVersion: number | null = null): OrderLineInput {
  return {
    mutationId,
    itemId: "40000000-0000-4000-8000-000000000004",
    selectedOptions: [
      {
        groupId: "50000000-0000-4000-8000-000000000005",
        optionId: "60000000-0000-4000-8000-000000000006",
      },
    ],
    quantity: 2,
    expectedVersion,
  };
}

function snapshot(status: RoomSnapshot["status"] = "open"): RoomSnapshot {
  return {
    schemaVersion: 1,
    roomId: ROOM_ID,
    version: 5,
    status,
    currentParticipantId: PARTICIPANT_ID,
    categories: [],
    members: [],
    orderLines: [],
    notices: [],
  };
}

function response(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

beforeEach(() => {
  localStorage.clear();
});

describe("OrderOutbox", () => {
  it("persists complete inputs in schema version 1 and ignores duplicate mutation IDs", () => {
    const now = vi.fn()
      .mockReturnValueOnce("2026-07-21T01:00:00.000Z")
      .mockReturnValueOnce("2026-07-21T01:00:01.000Z");
    const outbox = new OrderOutbox({ roomId: ROOM_ID, participantId: PARTICIPANT_ID, now });
    const pending = input("30000000-0000-4000-8000-000000000003");

    outbox.enqueue(pending);
    outbox.enqueue({ ...pending, quantity: 9 });

    expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!)).toEqual({
      schemaVersion: 1,
      entries: [{ input: pending, createdAt: "2026-07-21T01:00:00.000Z" }],
    });
    expect(outbox.entries()).toEqual([{ input: pending, createdAt: "2026-07-21T01:00:00.000Z" }]);
  });

  it("replays in creation order and removes each successful entry from storage", async () => {
    const first = input("30000000-0000-4000-8000-000000000003");
    const second = input("30000000-0000-4000-8000-000000000004");
    localStorage.setItem(STORAGE_KEY, JSON.stringify({
      schemaVersion: 1,
      entries: [
        { input: second, createdAt: "2026-07-21T01:00:02.000Z" },
        { input: first, createdAt: "2026-07-21T01:00:01.000Z" },
      ],
    }));
    const fetcher = vi.fn()
      .mockResolvedValueOnce(response(200, { line: { id: "line-first" } }))
      .mockResolvedValueOnce(response(200, { line: { id: "line-second" } }));
    const outbox = new OrderOutbox({ roomId: ROOM_ID, participantId: PARTICIPANT_ID, fetcher });

    const result = await outbox.replay(snapshot());

    expect(fetcher.mock.calls.map(([, init]) => JSON.parse(String(init?.body)).mutationId)).toEqual([
      first.mutationId,
      second.mutationId,
    ]);
    expect(result.replayed).toEqual([{ id: "line-first" }, { id: "line-second" }]);
    expect(outbox.entries()).toEqual([]);
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
  });

  it("returns locked after a successful mutation is followed by a 423 response", async () => {
    const first = input("30000000-0000-4000-8000-000000000003");
    const second = input("30000000-0000-4000-8000-000000000004");
    const fetcher = vi.fn()
      .mockResolvedValueOnce(response(200, { line: { id: "line-first" } }))
      .mockResolvedValueOnce(response(423, { error: { code: "room_locked" } }));
    const outbox = new OrderOutbox({ roomId: ROOM_ID, participantId: PARTICIPANT_ID, fetcher });
    outbox.enqueue(first);
    outbox.enqueue(second);

    await expect(outbox.replay(snapshot())).resolves.toEqual({
      replayed: [{ id: "line-first" }],
      discarded: 1,
      reason: "無法同步：點餐已結束",
    });
    expect(outbox.entries()).toEqual([]);
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
  });

  it("rebases a 409 conflict onto the latest trusted line version", async () => {
    const pending = input("30000000-0000-4000-8000-000000000003", 2);
    const latestLine = { id: "line-1", version: 7 };
    const fetcher = vi.fn()
      .mockResolvedValueOnce(response(409, { error: { code: "stale_version" }, line: latestLine }))
      .mockResolvedValueOnce(response(200, { line: { ...latestLine, version: 8 } }));
    const outbox = new OrderOutbox({ roomId: ROOM_ID, participantId: PARTICIPANT_ID, fetcher });
    outbox.enqueue(pending);

    await outbox.replay(snapshot());

    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(JSON.parse(String(fetcher.mock.calls[1]?.[1]?.body))).toEqual({
      ...pending,
      expectedVersion: 7,
    });
    expect(outbox.entries()).toEqual([]);
  });

  it("deduplicates corrupt persisted mutation IDs before replay", async () => {
    const pending = input("30000000-0000-4000-8000-000000000003");
    localStorage.setItem(STORAGE_KEY, JSON.stringify({
      schemaVersion: 1,
      entries: [
        { input: pending, createdAt: "2026-07-21T01:00:01.000Z" },
        { input: pending, createdAt: "2026-07-21T01:00:02.000Z" },
      ],
    }));
    const fetcher = vi.fn().mockResolvedValue(response(200, { line: { id: "line-1" } }));
    const outbox = new OrderOutbox({ roomId: ROOM_ID, participantId: PARTICIPANT_ID, fetcher });

    await outbox.replay(snapshot());

    expect(fetcher).toHaveBeenCalledOnce();
  });

  it("shares one in-flight replay so a mutation ID is never sent twice", async () => {
    let resolveResponse: ((value: Response) => void) | undefined;
    const pendingResponse = new Promise<Response>((resolve) => {
      resolveResponse = resolve;
    });
    const fetcher = vi.fn(() => pendingResponse);
    const outbox = new OrderOutbox({ roomId: ROOM_ID, participantId: PARTICIPANT_ID, fetcher });
    outbox.enqueue(input("30000000-0000-4000-8000-000000000003"));

    const first = outbox.replay(snapshot());
    const second = outbox.replay(snapshot());
    expect(fetcher).toHaveBeenCalledOnce();

    resolveResponse?.(response(200, { line: { id: "line-1" } }));
    await expect(Promise.all([first, second])).resolves.toEqual([
      { replayed: [{ id: "line-1" }], discarded: 0 },
      { replayed: [{ id: "line-1" }], discarded: 0 },
    ]);
    expect(fetcher).toHaveBeenCalledOnce();
  });

  it("discards pending entries with a visible reason when the room is locked", async () => {
    const fetcher = vi.fn();
    const outbox = new OrderOutbox({ roomId: ROOM_ID, participantId: PARTICIPANT_ID, fetcher });
    outbox.enqueue(input("30000000-0000-4000-8000-000000000003"));

    const result = await outbox.replay(snapshot("locked"));

    expect(fetcher).not.toHaveBeenCalled();
    expect(result).toEqual({
      replayed: [],
      discarded: 1,
      reason: "無法同步：點餐已結束",
    });
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
  });
});
