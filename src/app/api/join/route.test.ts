import { beforeEach, describe, expect, it, vi } from "vitest";

const { JoinRoomError, joinRoom } = vi.hoisted(() => {
  class MockJoinRoomError extends Error {
    constructor(readonly code: string) {
      super(code);
      this.name = "JoinRoomError";
    }
  }
  return { JoinRoomError: MockJoinRoomError, joinRoom: vi.fn() };
});

vi.mock("@/features/participants/server/join-room", () => ({
  JoinRoomError,
  joinRoom,
}));

import { POST } from "./route";

const ROOM_ID = "10000000-0000-4000-8000-000000000001";
const PARTICIPANT_ID = "20000000-0000-4000-8000-000000000002";
const INVITE_TOKEN = "0123456789abcdef0123456789abcdef";

function request(
  body: unknown,
  headers: Record<string, string> = {},
) {
  return new Request("http://0.0.0.0:3000/api/join", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      host: "127.0.0.1:3000",
      origin: "http://127.0.0.1:3000",
      ...headers,
    },
    body: JSON.stringify(body),
  });
}

describe("POST /api/join", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    joinRoom.mockResolvedValue({ roomId: ROOM_ID, participantId: PARTICIPANT_ID });
  });

  it.each([
    { nickname: "小美", roomCode: "2AB3CD" },
    { nickname: "小美", inviteToken: INVITE_TOKEN },
  ])("returns only committed membership identifiers", async (body) => {
    const response = await POST(request(body));
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload).toEqual({
      roomId: ROOM_ID,
      participantId: PARTICIPANT_ID,
    });
    expect(joinRoom).toHaveBeenCalledOnce();
    expect(joinRoom).toHaveBeenCalledWith(body);
    expect(JSON.stringify(payload)).not.toContain(INVITE_TOKEN);
  });

  it.each([
    [{ nickname: "小美" }, 400, "invalid_join_request"],
    [
      { nickname: "小美", roomCode: "2AB3CD", inviteToken: INVITE_TOKEN },
      400,
      "invalid_join_request",
    ],
    [{ nickname: "小美", roomCode: "2AB3CD", role: "host" }, 400, "invalid_join_request"],
    [
      {
        nickname: "小美",
        roomCode: "2AB3CD",
        p_user_id: "attacker-controlled-id",
      },
      400,
      "invalid_join_request",
    ],
    [{ nickname: "小美", roomCode: "ABC1EF" }, 400, "invalid_join_request"],
    [{ nickname: "小美", inviteToken: "too-short" }, 400, "invalid_join_request"],
  ] as const)("rejects a non-exact join schema", async (body, status, code) => {
    const response = await POST(request(body));

    expect(response.status).toBe(status);
    await expect(response.json()).resolves.toEqual({ error: { code } });
    expect(joinRoom).not.toHaveBeenCalled();
  });

  it("rejects cross-origin metadata before reading or joining", async () => {
    const response = await POST(
      request(
        { nickname: "小美", roomCode: "2AB3CD" },
        { origin: "https://attacker.example" },
      ),
    );

    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toEqual({
      error: { code: "cross_origin_request" },
    });
    expect(joinRoom).not.toHaveBeenCalled();
  });

  it("rejects oversized content before joining", async () => {
    const response = await POST(
      request(
        { nickname: "小美", roomCode: "2AB3CD" },
        { "content-length": "4097" },
      ),
    );

    expect(response.status).toBe(413);
    await expect(response.json()).resolves.toEqual({
      error: { code: "payload_too_large" },
    });
    expect(joinRoom).not.toHaveBeenCalled();
  });

  it.each([
    ["invalid_nickname", 400],
    ["invalid_join_request", 400],
    ["auth_failed", 401],
    ["room_unavailable", 404],
    ["invalid_credential", 404],
    ["nickname_taken", 409],
    ["room_full", 429],
    ["join_failed", 500],
  ] as const)("maps %s to a safe response", async (errorCode, status) => {
    joinRoom.mockRejectedValue(
      new JoinRoomError(errorCode),
    );

    const response = await POST(
      request({ nickname: "小美", inviteToken: INVITE_TOKEN }),
    );
    const payload = await response.json();

    expect(response.status).toBe(status);
    expect(payload).toEqual({
      error: { code: errorCode },
    });
    expect(JSON.stringify(payload)).not.toContain(INVITE_TOKEN);
  });

  it("hides unexpected server and database details", async () => {
    joinRoom.mockRejectedValue(
      new Error(`sensitive database message ${INVITE_TOKEN}`),
    );

    const response = await POST(
      request({ nickname: "小美", inviteToken: INVITE_TOKEN }),
    );

    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toEqual({
      error: { code: "join_failed" },
    });
  });
});
