import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  loadRecognitionProgress,
  RecognitionProgressError,
} from "./recognition-progress";

const ROOM_ID = "10000000-0000-4000-8000-000000000001";

const mocks = vi.hoisted(() => ({
  getUser: vi.fn(),
  roomMaybeSingle: vi.fn(),
  imageOrder: vi.fn(),
  jobOrder: vi.fn(),
  userFrom: vi.fn(),
  createUserScopedSupabaseClient: vi.fn(),
  createServiceRoleSupabaseClient: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => ({
  createUserScopedSupabaseClient: mocks.createUserScopedSupabaseClient,
  createServiceRoleSupabaseClient: mocks.createServiceRoleSupabaseClient,
}));

function tableQuery(order: ReturnType<typeof vi.fn>) {
  return {
    select: vi.fn(() => ({
      eq: vi.fn(() => ({ order })),
    })),
  };
}

describe("loadRecognitionProgress", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getUser.mockResolvedValue({
      data: { user: { id: "host-user" } },
      error: null,
    });
    mocks.roomMaybeSingle.mockResolvedValue({
      data: { id: ROOM_ID, status: "reviewing" },
      error: null,
    });
    mocks.imageOrder.mockResolvedValue({
      data: [
        { id: "20000000-0000-4000-8000-000000000002", position: 0 },
        { id: "30000000-0000-4000-8000-000000000003", position: 1 },
      ],
      error: null,
    });
    mocks.jobOrder.mockResolvedValue({
      data: [
        {
          id: "40000000-0000-4000-8000-000000000004",
          image_id: "20000000-0000-4000-8000-000000000002",
          status: "completed",
          attempt_count: 1,
        },
        {
          id: "50000000-0000-4000-8000-000000000005",
          image_id: "30000000-0000-4000-8000-000000000003",
          status: "failed",
          attempt_count: 3,
        },
      ],
      error: null,
    });
    mocks.userFrom.mockImplementation((table: string) => {
      if (table === "rooms") {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({ maybeSingle: mocks.roomMaybeSingle })),
          })),
        };
      }
      return table === "menu_images"
        ? tableQuery(mocks.imageOrder)
        : tableQuery(mocks.jobOrder);
    });
    mocks.createUserScopedSupabaseClient.mockResolvedValue({
      auth: { getUser: mocks.getUser },
      from: mocks.userFrom,
    });
    mocks.createServiceRoleSupabaseClient.mockReturnValue({
      from: vi.fn((table: string) =>
        table === "menu_images"
          ? tableQuery(mocks.imageOrder)
          : tableQuery(mocks.jobOrder),
      ),
    });
  });

  it("returns host-scoped page states and terminal readiness", async () => {
    await expect(loadRecognitionProgress(ROOM_ID)).resolves.toEqual({
      roomId: ROOM_ID,
      roomStatus: "reviewing",
      pages: [
        {
          imageId: "20000000-0000-4000-8000-000000000002",
          jobId: "40000000-0000-4000-8000-000000000004",
          position: 0,
          status: "completed",
          attempts: 1,
        },
        {
          imageId: "30000000-0000-4000-8000-000000000003",
          jobId: "50000000-0000-4000-8000-000000000005",
          position: 1,
          status: "failed",
          attempts: 3,
        },
      ],
      allTerminal: true,
      reviewReady: true,
    });
    expect(mocks.userFrom).toHaveBeenCalledWith("menu_images");
    expect(mocks.userFrom).toHaveBeenCalledWith("recognition_jobs");
    expect(mocks.createServiceRoleSupabaseClient).not.toHaveBeenCalled();
  });

  it("reports the current room status while recognition is active", async () => {
    mocks.roomMaybeSingle.mockResolvedValue({
      data: { id: ROOM_ID, status: "recognizing" },
      error: null,
    });
    mocks.jobOrder.mockResolvedValue({
      data: [
        {
          id: "40000000-0000-4000-8000-000000000004",
          image_id: "20000000-0000-4000-8000-000000000002",
          status: "processing",
          attempt_count: 1,
        },
        {
          id: "50000000-0000-4000-8000-000000000005",
          image_id: "30000000-0000-4000-8000-000000000003",
          status: "queued",
          attempt_count: 0,
        },
      ],
      error: null,
    });

    await expect(loadRecognitionProgress(ROOM_ID)).resolves.toMatchObject({
      roomStatus: "recognizing",
      allTerminal: false,
      reviewReady: false,
    });
  });

  it("rejects an unauthenticated caller before using the service client", async () => {
    mocks.getUser.mockResolvedValue({ data: { user: null }, error: null });

    await expect(loadRecognitionProgress(ROOM_ID)).rejects.toMatchObject({
      code: "unauthorized",
    });
    expect(mocks.createServiceRoleSupabaseClient).not.toHaveBeenCalled();
  });

  it("does not reveal a room hidden by host RLS", async () => {
    mocks.roomMaybeSingle.mockResolvedValue({ data: null, error: null });

    await expect(loadRecognitionProgress(ROOM_ID)).rejects.toEqual(
      new RecognitionProgressError("not_found"),
    );
    expect(mocks.imageOrder).not.toHaveBeenCalled();
    expect(mocks.jobOrder).not.toHaveBeenCalled();
    expect(mocks.createServiceRoleSupabaseClient).not.toHaveBeenCalled();
  });

  it("maps an authenticated table permission failure to a query error", async () => {
    mocks.imageOrder.mockResolvedValue({
      data: null,
      error: { code: "42501" },
    });

    await expect(loadRecognitionProgress(ROOM_ID)).rejects.toMatchObject({
      code: "query_failed",
    });
    expect(mocks.createServiceRoleSupabaseClient).not.toHaveBeenCalled();
  });
});
