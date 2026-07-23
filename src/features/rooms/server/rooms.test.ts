import { beforeEach, describe, expect, it, vi } from "vitest";

const { createUserScopedSupabaseClient } = vi.hoisted(() => ({
  createUserScopedSupabaseClient: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => ({
  createUserScopedSupabaseClient,
}));

import { createRoom } from "./rooms";

describe("createRoom", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("signs in anonymously before creating a room when no session exists", async () => {
    const getSession = vi.fn().mockResolvedValue({
      data: { session: null },
      error: null,
    });
    const signInAnonymously = vi.fn().mockResolvedValue({
      data: {
        session: { access_token: "anonymous-token" },
        user: { id: "host-id" },
      },
      error: null,
    });
    const rpc = vi.fn().mockResolvedValue({
      data: "10000000-0000-0000-0000-000000000001",
      error: null,
    });

    createUserScopedSupabaseClient.mockResolvedValue({
      auth: { getSession, signInAnonymously },
      rpc,
    });

    await expect(createRoom()).resolves.toEqual({
      id: "10000000-0000-0000-0000-000000000001",
    });
    expect(signInAnonymously).toHaveBeenCalledOnce();
    expect(rpc).toHaveBeenCalledWith("create_room");
    expect(signInAnonymously.mock.invocationCallOrder[0]).toBeLessThan(
      rpc.mock.invocationCallOrder[0],
    );
  });

  it("keeps an existing session and creates the room directly", async () => {
    const signInAnonymously = vi.fn();
    const rpc = vi.fn().mockResolvedValue({
      data: "20000000-0000-0000-0000-000000000002",
      error: null,
    });

    createUserScopedSupabaseClient.mockResolvedValue({
      auth: {
        getSession: vi.fn().mockResolvedValue({
          data: {
            session: {
              access_token: "existing-token",
              user: { id: "existing-host-id" },
            },
          },
          error: null,
        }),
        signInAnonymously,
      },
      rpc,
    });

    await expect(createRoom()).resolves.toEqual({
      id: "20000000-0000-0000-0000-000000000002",
    });
    expect(signInAnonymously).not.toHaveBeenCalled();
  });
});
