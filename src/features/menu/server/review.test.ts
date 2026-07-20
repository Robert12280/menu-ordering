import { beforeEach, describe, expect, it, vi } from "vitest";
import { loadMenuReview } from "./review";

const ROOM_ID = "10000000-0000-4000-8000-000000000001";

const mocks = vi.hoisted(() => ({
  createSignedUrl: vi.fn(),
  createServiceRoleSupabaseClient: vi.fn(),
  createUserScopedSupabaseClient: vi.fn(),
  getUser: vi.fn(),
  hostRoomMaybeSingle: vi.fn(),
  reviewRoomMaybeSingle: vi.fn(),
  serviceFrom: vi.fn(),
  serviceRpc: vi.fn(),
  serviceStorageFrom: vi.fn(),
  userFrom: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => ({
  createServiceRoleSupabaseClient: mocks.createServiceRoleSupabaseClient,
  createUserScopedSupabaseClient: mocks.createUserScopedSupabaseClient,
}));

function orderedQuery(result: unknown) {
  return {
    select: vi.fn(() => ({
      eq: vi.fn(() => ({
        order: vi.fn().mockResolvedValue(result),
      })),
    })),
  };
}

function roomQuery() {
  return {
    select: vi.fn((columns: string) => {
      if (columns === "id") {
        return {
          eq: vi.fn(() => ({ maybeSingle: mocks.hostRoomMaybeSingle })),
        };
      }
      return {
        eq: vi.fn(() => ({
          eq: vi.fn(() => ({ maybeSingle: mocks.reviewRoomMaybeSingle })),
        })),
      };
    }),
  };
}

function directTable(table: string) {
  if (table === "rooms") return roomQuery();
  if (table === "menu_images") {
    return orderedQuery({
      data: [{ storage_path: "room/image", position: 0 }],
      error: null,
    });
  }
  return orderedQuery({ data: [], error: null });
}

describe("loadMenuReview", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getUser.mockResolvedValue({
      data: { user: { id: "host-user" } },
      error: null,
    });
    mocks.hostRoomMaybeSingle.mockResolvedValue({
      data: { id: ROOM_ID },
      error: null,
    });
    mocks.reviewRoomMaybeSingle.mockResolvedValue({
      data: { id: ROOM_ID, menu_version: 1, status: "reviewing" },
      error: null,
    });
    mocks.userFrom.mockImplementation(directTable);
    mocks.serviceFrom.mockImplementation(directTable);
    mocks.createSignedUrl.mockResolvedValue({
      data: { signedUrl: "http://storage.local/signed-image" },
      error: null,
    });
    mocks.serviceStorageFrom.mockReturnValue({
      createSignedUrl: mocks.createSignedUrl,
    });
    mocks.serviceRpc.mockResolvedValue({ data: null, error: null });
    mocks.createUserScopedSupabaseClient.mockResolvedValue({
      auth: { getUser: mocks.getUser },
      from: mocks.userFrom,
    });
    mocks.createServiceRoleSupabaseClient.mockReturnValue({
      from: mocks.serviceFrom,
      rpc: mocks.serviceRpc,
      storage: { from: mocks.serviceStorageFrom },
    });
  });

  it("uses the verified host client for every direct table read", async () => {
    await expect(loadMenuReview(ROOM_ID)).resolves.toMatchObject({
      draft: { version: 1, categories: [], warnings: [] },
      imageUrls: ["http://storage.local/signed-image"],
      roomStatus: "reviewing",
    });

    for (const table of [
      "rooms",
      "categories",
      "menu_items",
      "option_groups",
      "menu_options",
      "recognition_jobs",
      "menu_images",
    ]) {
      expect(mocks.userFrom).toHaveBeenCalledWith(table);
    }
    expect(mocks.serviceFrom).not.toHaveBeenCalled();
    expect(mocks.serviceStorageFrom).toHaveBeenCalledWith("menu-images");
    expect(mocks.serviceRpc).not.toHaveBeenCalled();
  });

  it("rejects a non-owner before creating a service client", async () => {
    mocks.hostRoomMaybeSingle.mockResolvedValue({ data: null, error: null });

    await expect(loadMenuReview(ROOM_ID)).rejects.toMatchObject({
      code: "not_found",
    });
    expect(mocks.createServiceRoleSupabaseClient).not.toHaveBeenCalled();
    expect(mocks.userFrom).toHaveBeenCalledTimes(1);
  });

  it("reserves the service client RPC for the published snapshot", async () => {
    mocks.reviewRoomMaybeSingle.mockResolvedValue({
      data: { id: ROOM_ID, menu_version: 2, status: "open" },
      error: null,
    });
    mocks.serviceRpc.mockResolvedValue({
      data: { schemaVersion: 1, version: 2, categories: [] },
      error: null,
    });

    await expect(loadMenuReview(ROOM_ID)).resolves.toMatchObject({
      roomStatus: "open",
      draft: { version: 2, categories: [], warnings: [] },
    });
    expect(mocks.serviceRpc).toHaveBeenCalledWith(
      "get_published_menu_snapshot",
      { p_room_id: ROOM_ID },
    );
    expect(mocks.serviceFrom).not.toHaveBeenCalled();
  });
});
