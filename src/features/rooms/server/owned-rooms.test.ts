import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  getOwnedRoom,
  listOwnedRooms,
  OwnedRoomAccessError,
} from "./owned-rooms";

const NOW = new Date("2026-07-24T04:00:00.000Z");
const ROOM_ID = "10000000-0000-4000-8000-000000000001";

function queryResult<T>(result: T) {
  const builder = {} as {
    neq: ReturnType<typeof vi.fn>;
    gt: ReturnType<typeof vi.fn>;
    eq: ReturnType<typeof vi.fn>;
    order: ReturnType<typeof vi.fn>;
    maybeSingle: ReturnType<typeof vi.fn>;
    then(
      resolve: (value: T) => unknown,
      reject: (reason: unknown) => unknown,
    ): Promise<unknown>;
  };
  builder.neq = vi.fn(() => builder);
  builder.gt = vi.fn(() => builder);
  builder.eq = vi.fn(() => builder);
  builder.order = vi.fn(() => builder);
  builder.maybeSingle = vi.fn(async () => result);
  builder.then = (resolve, reject) =>
    Promise.resolve(result).then(resolve, reject);
  return builder;
}

function clientFor<T>(builder: T) {
  const signInAnonymously = vi.fn();
  return {
    client: {
      auth: { signInAnonymously },
      from: vi.fn(() => ({ select: vi.fn(() => builder) })),
    },
    signInAnonymously,
  };
}

describe("owned rooms", () => {
  beforeEach(() => vi.clearAllMocks());

  it("maps RLS-scoped rows and asks Supabase for active rooms in stable order", async () => {
    const builder = queryResult({
      data: [{
        id: ROOM_ID,
        code: "ABC234",
        status: "recognizing",
        created_at: "2026-07-24T01:00:00.000Z",
        last_activity_at: "2026-07-24T03:00:00.000Z",
        expires_at: "2026-07-25T03:00:00.000Z",
      }],
      error: null,
    });
    const { client, signInAnonymously } = clientFor(builder);

    await expect(listOwnedRooms({ client: client as never, now: NOW }))
      .resolves.toEqual([{
        id: ROOM_ID,
        code: "ABC234",
        status: "recognizing",
        createdAt: "2026-07-24T01:00:00.000Z",
        lastActivityAt: "2026-07-24T03:00:00.000Z",
        expiresAt: "2026-07-25T03:00:00.000Z",
      }]);
    expect(builder.neq).toHaveBeenCalledWith("status", "expired");
    expect(builder.gt).toHaveBeenCalledWith("expires_at", NOW.toISOString());
    expect(builder.order).toHaveBeenNthCalledWith(
      1, "last_activity_at", { ascending: false },
    );
    expect(builder.order).toHaveBeenNthCalledWith(
      2, "created_at", { ascending: false },
    );
    expect(builder.order).toHaveBeenNthCalledWith(
      3, "id", { ascending: false },
    );
    expect(signInAnonymously).not.toHaveBeenCalled();
  });

  it("returns an empty list for the anonymous RLS result without signing in", async () => {
    const builder = queryResult({ data: [], error: null });
    const { client, signInAnonymously } = clientFor(builder);
    await expect(listOwnedRooms({ client: client as never, now: NOW }))
      .resolves.toEqual([]);
    expect(signInAnonymously).not.toHaveBeenCalled();
  });

  it("maps query failures without leaking the database error", async () => {
    const builder = queryResult({ data: null, error: { code: "42501" } });
    const { client } = clientFor(builder);
    await expect(listOwnedRooms({ client: client as never, now: NOW }))
      .rejects.toEqual(new OwnedRoomAccessError("query_failed"));
  });

  it("loads one RLS-visible room, including expired status for the resume page", async () => {
    const builder = queryResult({
      data: {
        id: ROOM_ID,
        code: "ABC234",
        status: "expired",
        created_at: "2026-07-23T01:00:00.000Z",
        last_activity_at: "2026-07-23T02:00:00.000Z",
        expires_at: "2026-07-24T02:00:00.000Z",
      },
      error: null,
    });
    const { client } = clientFor(builder);
    await expect(getOwnedRoom(ROOM_ID, { client: client as never }))
      .resolves.toMatchObject({ id: ROOM_ID, status: "expired" });
    expect(builder.eq).toHaveBeenCalledWith("id", ROOM_ID);
  });

  it("maps single-room query failures without leaking the database error", async () => {
    const builder = queryResult({ data: null, error: { code: "42501" } });
    const { client } = clientFor(builder);
    await expect(getOwnedRoom(ROOM_ID, { client: client as never }))
      .rejects.toEqual(new OwnedRoomAccessError("query_failed"));
  });

  it("uses the same not-found result for an invalid id and an RLS-hidden room", async () => {
    const hidden = queryResult({ data: null, error: null });
    const { client } = clientFor(hidden);
    await expect(getOwnedRoom(ROOM_ID, { client: client as never }))
      .rejects.toEqual(new OwnedRoomAccessError("not_found"));
    await expect(getOwnedRoom("not-a-uuid", { client: client as never }))
      .rejects.toEqual(new OwnedRoomAccessError("not_found"));
  });
});
