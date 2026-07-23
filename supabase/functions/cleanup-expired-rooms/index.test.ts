import { describe, expect, it, vi } from "vitest";
import {
  handleCleanupExpiredRoomsRequest,
  type CleanupDatabaseAdapter,
  type CleanupStorageAdapter,
} from "./index";

const SECRET = "cleanup-secret";

function request(secret = SECRET) {
  return new Request("http://edge.test/cleanup-expired-rooms", {
    method: "POST",
    headers: { "x-cleanup-cron-secret": secret },
  });
}

function database(
  claims: Awaited<ReturnType<CleanupDatabaseAdapter["claimExpiredRooms"]>> = [],
) {
  const adapter: CleanupDatabaseAdapter = {
    claimExpiredRooms: vi.fn().mockResolvedValue(claims),
    finalizeExpiredRoom: vi.fn().mockResolvedValue(true),
  };
  return adapter;
}

function storage(listPages: Array<Array<{ name: string }>>) {
  const pages = [...listPages];
  const adapter: CleanupStorageAdapter = {
    list: vi.fn().mockImplementation(async () => pages.shift() ?? []),
    remove: vi.fn().mockResolvedValue(undefined),
  };
  return adapter;
}

describe("cleanup-expired-rooms Edge function", () => {
  it("rejects an invalid cron secret before claiming rooms", async () => {
    const db = database();

    const response = await handleCleanupExpiredRoomsRequest(request("wrong"), {
      cronSecret: SECRET,
      database: db,
      storage: storage([]),
    });

    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toEqual({
      error: { code: "unauthorized" },
    });
    expect(db.claimExpiredRooms).not.toHaveBeenCalled();
  });

  it("claims at most fifty rooms per invocation", async () => {
    const db = database();

    await handleCleanupExpiredRoomsRequest(request(), {
      cronSecret: SECRET,
      database: db,
      storage: storage([]),
    });

    expect(db.claimExpiredRooms).toHaveBeenCalledWith(50);
  });

  it("deletes paged storage objects then finalizes the room", async () => {
    const db = database([
      {
        roomId: "room-1",
        claimToken: "token-1",
        storagePrefix: "room-1/",
      },
    ]);
    const bucket = storage([
      Array.from({ length: 100 }, (_, index) => ({ name: `file-${index}` })),
      [{ name: "tail-file" }],
      [],
    ]);

    const response = await handleCleanupExpiredRoomsRequest(request(), {
      cronSecret: SECRET,
      database: db,
      storage: bucket,
    });

    expect(bucket.list).toHaveBeenNthCalledWith(1, "room-1/", 100);
    expect(bucket.remove).toHaveBeenNthCalledWith(
      1,
      Array.from({ length: 100 }, (_, index) => `file-${index}`),
    );
    expect(bucket.remove).toHaveBeenNthCalledWith(2, ["tail-file"]);
    expect(db.finalizeExpiredRoom).toHaveBeenCalledWith("room-1", "token-1");
    await expect(response.json()).resolves.toEqual({
      claimed: 1,
      deleted: 1,
      retried: 0,
      failed: 0,
    });
  });

  it("records retried when the claim can no longer be finalized", async () => {
    const db = database([
      {
        roomId: "room-2",
        claimToken: "token-2",
        storagePrefix: "room-2/",
      },
    ]);
    vi.mocked(db.finalizeExpiredRoom).mockResolvedValue(false);

    const response = await handleCleanupExpiredRoomsRequest(request(), {
      cronSecret: SECRET,
      database: db,
      storage: storage([[]]),
    });

    await expect(response.json()).resolves.toEqual({
      claimed: 1,
      deleted: 0,
      retried: 1,
      failed: 0,
    });
  });

  it("returns 200 and counts failures per room", async () => {
    const db = database([
      {
        roomId: "room-3",
        claimToken: "token-3",
        storagePrefix: "room-3/",
      },
      {
        roomId: "room-4",
        claimToken: "token-4",
        storagePrefix: "room-4/",
      },
    ]);
    const bucket: CleanupStorageAdapter = {
      list: vi
        .fn()
        .mockRejectedValueOnce(new Error("storage down"))
        .mockResolvedValueOnce([]),
      remove: vi.fn().mockResolvedValue(undefined),
    };

    const response = await handleCleanupExpiredRoomsRequest(request(), {
      cronSecret: SECRET,
      database: db,
      storage: bucket,
    });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      claimed: 2,
      deleted: 1,
      retried: 0,
      failed: 1,
    });
  });
});
