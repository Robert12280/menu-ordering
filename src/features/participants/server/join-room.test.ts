import { beforeEach, describe, expect, it, vi } from "vitest";

const clientFactories = vi.hoisted(() => ({
  createUserScopedSupabaseClient: vi.fn(),
}));
const { safeLogger } = vi.hoisted(() => ({
  safeLogger: {
    info: vi.fn(),
    error: vi.fn(),
  },
}));

vi.mock("@/lib/supabase/server", () => clientFactories);
vi.mock("@/lib/observability/safe-logger", () => ({ safeLogger }));

import { joinRoom, JoinRoomError } from "./join-room";

const ROOM_ID = "10000000-0000-4000-8000-000000000001";
const PARTICIPANT_ID = "20000000-0000-4000-8000-000000000002";
const INVITE_TOKEN = "0123456789abcdef0123456789abcdef";

function clientFixture({
  currentUser = { id: "user-id" },
  rpcData = [{
    room_id: ROOM_ID,
    participant_id: PARTICIPANT_ID,
    member_joined: false,
    room_version: 7,
  }],
  rpcError = null,
  signInError = null,
  signedInUser = { id: "anonymous-id" },
}: {
  currentUser?: { id: string } | null;
  rpcData?: unknown;
  rpcError?: { code?: string; message?: string } | null;
  signInError?: { message: string } | null;
  signedInUser?: { id: string } | null;
} = {}) {
  const getUser = vi.fn().mockResolvedValue({
    data: { user: currentUser },
    error: currentUser ? null : { message: "Auth session missing" },
  });
  const signInAnonymously = vi.fn().mockResolvedValue({
    data: { user: signedInUser },
    error: signInError,
  });
  const rpc = vi.fn().mockResolvedValue({ data: rpcData, error: rpcError });
  const client = { auth: { getUser, signInAnonymously }, rpc };
  return { client, getUser, rpc, signInAnonymously };
}

describe("joinRoom", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("restores an existing identity with one normalized short-code RPC", async () => {
    const { client, rpc, signInAnonymously } = clientFixture();
    const broadcast = vi.fn();

    await expect(
      joinRoom(
        {
          nickname: "  Amy  ",
          roomCode: " 2ab3cd ",
          p_user_id: "attacker-controlled-id",
        } as never,
        { client, broadcast },
      ),
    ).resolves.toEqual({ roomId: ROOM_ID, participantId: PARTICIPANT_ID });
    expect(signInAnonymously).not.toHaveBeenCalled();
    expect(rpc).toHaveBeenCalledOnce();
    expect(rpc).toHaveBeenCalledWith("join_room", {
      p_invite_token: null,
      p_nickname: "Amy",
      p_nickname_key: "amy",
      p_room_code: "2AB3CD",
    });
    expect(broadcast).not.toHaveBeenCalled();
  });

  it("broadcasts a committed first join with the returned room version", async () => {
    const { client, rpc } = clientFixture({
      rpcData: [{
        room_id: ROOM_ID,
        participant_id: PARTICIPANT_ID,
        member_joined: true,
        room_version: 8,
      }],
    });
    const broadcast = vi.fn().mockResolvedValue(undefined);

    await expect(
      joinRoom({ nickname: "小美", roomCode: "2AB3CD" }, { client, broadcast }),
    ).resolves.toEqual({ roomId: ROOM_ID, participantId: PARTICIPANT_ID });

    expect(rpc.mock.invocationCallOrder[0]).toBeLessThan(
      broadcast.mock.invocationCallOrder[0],
    );
    expect(broadcast).toHaveBeenCalledWith({
      roomId: ROOM_ID,
      version: 8,
      entity: "member",
      action: "joined",
    });
  });

  it("keeps a committed first join successful when its broadcast fails", async () => {
    const { client } = clientFixture({
      rpcData: [{
        room_id: ROOM_ID,
        participant_id: PARTICIPANT_ID,
        member_joined: true,
        room_version: 8,
      }],
    });

    await expect(
      joinRoom(
        { nickname: "小美", roomCode: "2AB3CD" },
        { client, broadcast: vi.fn().mockRejectedValue(new Error("offline")) },
      ),
    ).resolves.toEqual({ roomId: ROOM_ID, participantId: PARTICIPANT_ID });
  });

  it.each([
    [{ room_id: ROOM_ID, participant_id: PARTICIPANT_ID }],
    [{ room_id: ROOM_ID, participant_id: PARTICIPANT_ID, member_joined: "yes", room_version: 8 }],
    [{ room_id: ROOM_ID, participant_id: PARTICIPANT_ID, member_joined: true, room_version: 8.5 }],
    [{ room_id: ROOM_ID, participant_id: PARTICIPANT_ID, member_joined: true, room_version: -1 }],
  ])("rejects malformed join metadata without broadcasting", async (rpcData) => {
    const { client } = clientFixture({ rpcData });
    const broadcast = vi.fn();

    await expect(
      joinRoom({ nickname: "小美", roomCode: "2AB3CD" }, { client, broadcast }),
    ).rejects.toEqual(new JoinRoomError("join_failed"));
    expect(broadcast).not.toHaveBeenCalled();
  });

  it("signs in anonymously once before joining when identity is absent", async () => {
    const { client, rpc, signInAnonymously } = clientFixture({
      currentUser: null,
    });

    await expect(
      joinRoom(
        { nickname: "小美", inviteToken: INVITE_TOKEN },
        { client },
      ),
    ).resolves.toEqual({ roomId: ROOM_ID, participantId: PARTICIPANT_ID });
    expect(signInAnonymously).toHaveBeenCalledOnce();
    expect(signInAnonymously.mock.invocationCallOrder[0]).toBeLessThan(
      rpc.mock.invocationCallOrder[0],
    );
    expect(rpc).toHaveBeenCalledWith("join_room", {
      p_invite_token: INVITE_TOKEN,
      p_nickname: "小美",
      p_nickname_key: "小美",
      p_room_code: null,
    });
  });

  it("stops safely when anonymous authentication fails", async () => {
    const { client, rpc, signInAnonymously } = clientFixture({
      currentUser: null,
      signInError: { message: "sensitive auth detail" },
      signedInUser: null,
    });

    const result = joinRoom(
      { nickname: "小美", roomCode: "2AB3CD" },
      { client },
    );

    await expect(result).rejects.toMatchObject({ code: "auth_failed" });
    await expect(result).rejects.not.toThrow(/sensitive auth detail/u);
    expect(signInAnonymously).toHaveBeenCalledOnce();
    expect(rpc).not.toHaveBeenCalled();
    expect(safeLogger.error).toHaveBeenCalledWith("join_room_auth_failed", {
      errorCode: "auth_failed",
      status: "failed",
    });
  });

  it.each([
    { nickname: "小美" },
    { nickname: "小美", roomCode: "2AB3CD", inviteToken: INVITE_TOKEN },
    { nickname: "小美", roomCode: "ABC1EF" },
    { nickname: "小美", inviteToken: "too-short" },
  ])("rejects an invalid or ambiguous credential before auth", async (input) => {
    const { client, getUser, rpc } = clientFixture();

    await expect(
      joinRoom(input as never, { client }),
    ).rejects.toMatchObject({ code: "invalid_join_request" });
    expect(getUser).not.toHaveBeenCalled();
    expect(rpc).not.toHaveBeenCalled();
  });

  it.each([
    ["P1001", "nickname_taken"],
    ["P1002", "room_full"],
    ["P1003", "room_unavailable"],
    ["P1004", "invalid_credential"],
  ])("maps RPC code %s without exposing its DB message", async (dbCode, code) => {
    const { client } = clientFixture({
      rpcError: {
        code: dbCode,
        message: `sensitive db message ${INVITE_TOKEN}`,
      },
    });

    const result = joinRoom(
      { nickname: "小美", roomCode: "2AB3CD" },
      { client },
    );

    await expect(result).rejects.toMatchObject({ code });
    await expect(result).rejects.not.toThrow(/sensitive|0123456789abcdef/u);
  });

  it("maps an unexpected RPC failure to one fixed safe error", async () => {
    const { client } = clientFixture({
      rpcError: {
        code: "XX999",
        message: `database exploded around ${INVITE_TOKEN}`,
      },
    });

    const result = joinRoom(
      { nickname: "小美", roomCode: "2AB3CD" },
      { client },
    );

    await expect(result).rejects.toEqual(new JoinRoomError("join_failed"));
    await expect(result).rejects.not.toThrow(/database|0123456789abcdef/u);
    expect(safeLogger.error).toHaveBeenCalledWith("join_room_rpc_failed", {
      errorCode: "join_failed",
      status: "failed",
    });
  });

  it("uses one request-scoped client for authentication and the RPC", async () => {
    const { client, rpc } = clientFixture();
    clientFactories.createUserScopedSupabaseClient.mockResolvedValue(client);

    await expect(
      joinRoom({ nickname: "小美", roomCode: "2AB3CD" }),
    ).resolves.toEqual({ roomId: ROOM_ID, participantId: PARTICIPANT_ID });

    expect(clientFactories.createUserScopedSupabaseClient).toHaveBeenCalledOnce();
    expect(rpc).toHaveBeenCalledOnce();
  });
});
