import {
  NicknameValidationError,
  normalizeNickname,
} from "../domain/nickname";
import {
  broadcastRoomChange,
  type RoomChangeBroadcaster,
} from "@/features/realtime/server/broadcast-room-change";
import { safeLogger } from "@/lib/observability/safe-logger";
import { createUserScopedSupabaseClient } from "@/lib/supabase/server";

const ROOM_CODE_PATTERN = /^[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{6}$/u;
const INVITE_TOKEN_PATTERN = /^[0-9a-f]{32}$/u;
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;

export type JoinRoomErrorCode =
  | "invalid_nickname"
  | "invalid_join_request"
  | "auth_failed"
  | "nickname_taken"
  | "room_full"
  | "room_unavailable"
  | "invalid_credential"
  | "join_failed";

export class JoinRoomError extends Error {
  constructor(readonly code: JoinRoomErrorCode) {
    super(code);
    this.name = "JoinRoomError";
  }
}

export type JoinRoomInput =
  | { nickname: string; roomCode: string; inviteToken?: never }
  | { nickname: string; inviteToken: string; roomCode?: never };

interface AuthUser {
  id: string;
}

interface AuthResult {
  data: { user: AuthUser | null };
  error: unknown;
}

interface JoinRoomRpcArguments {
  p_invite_token: string | null;
  p_nickname: string;
  p_nickname_key: string;
  p_room_code: string | null;
}

interface JoinRoomRpcRow {
  room_id: string;
  participant_id: string;
  member_joined: boolean;
  room_version: number;
}

interface JoinRoomRpcError {
  code?: string;
  message?: string;
}

export interface JoinRoomAuthClient {
  auth: {
    getUser(): Promise<AuthResult>;
    signInAnonymously(): Promise<AuthResult>;
  };
}

export interface JoinRoomRpcClient {
  rpc(
    functionName: "join_room",
    arguments_: JoinRoomRpcArguments,
  ): Promise<{
    data: unknown;
    error: JoinRoomRpcError | null;
  }>;
}

export interface JoinRoomClient
  extends JoinRoomAuthClient,
    JoinRoomRpcClient {}

export interface JoinedRoom {
  roomId: string;
  participantId: string;
}

function normalizedCredential(input: JoinRoomInput): {
  inviteToken: string | null;
  roomCode: string | null;
} {
  const record = input as Record<string, unknown>;
  const hasRoomCode = typeof record.roomCode === "string";
  const hasInviteToken = typeof record.inviteToken === "string";
  if (hasRoomCode === hasInviteToken) {
    throw new JoinRoomError("invalid_join_request");
  }

  if (hasRoomCode) {
    const roomCode = (record.roomCode as string)
      .trim()
      .normalize("NFKC")
      .toUpperCase();
    if (!ROOM_CODE_PATTERN.test(roomCode)) {
      throw new JoinRoomError("invalid_join_request");
    }
    return { inviteToken: null, roomCode };
  }

  const inviteToken = record.inviteToken as string;
  if (!INVITE_TOKEN_PATTERN.test(inviteToken)) {
    throw new JoinRoomError("invalid_join_request");
  }
  return { inviteToken, roomCode: null };
}

function mapRpcError(error: JoinRoomRpcError): JoinRoomError {
  const mapping: Record<string, JoinRoomErrorCode> = {
    P1001: "nickname_taken",
    P1002: "room_full",
    P1003: "room_unavailable",
    P1004: "invalid_credential",
  };
  return new JoinRoomError(mapping[error.code ?? ""] ?? "join_failed");
}

export async function joinRoom(
  input: JoinRoomInput,
  dependencies: {
    client?: JoinRoomClient;
    broadcast?: RoomChangeBroadcaster;
  } = {},
): Promise<JoinedRoom> {
  const credential = normalizedCredential(input);
  let nickname;
  try {
    nickname = normalizeNickname(input.nickname);
  } catch (error) {
    if (error instanceof NicknameValidationError) {
      throw new JoinRoomError("invalid_nickname");
    }
    throw error;
  }

  const client =
    dependencies.client ??
    ((await createUserScopedSupabaseClient()) as unknown as JoinRoomClient);
  let currentUser: AuthUser | null;
  try {
    const current = await client.auth.getUser();
    currentUser = current.data.user;
    if (!currentUser) {
      const signedIn = await client.auth.signInAnonymously();
      if (signedIn.error || !signedIn.data.user) {
        throw new JoinRoomError("auth_failed");
      }
      currentUser = signedIn.data.user;
    }
  } catch (error) {
    if (error instanceof JoinRoomError) {
      if (error.code === "auth_failed") {
        safeLogger.error("join_room_auth_failed", {
          errorCode: "auth_failed",
          status: "failed",
        });
      }
      throw error;
    }
    safeLogger.error("join_room_auth_failed", {
      errorCode: "auth_failed",
      status: "failed",
    });
    throw new JoinRoomError("auth_failed");
  }
  if (!currentUser) throw new JoinRoomError("auth_failed");

  let rpcResult: Awaited<ReturnType<JoinRoomRpcClient["rpc"]>>;
  try {
    rpcResult = await client.rpc("join_room", {
      p_invite_token: credential.inviteToken,
      p_nickname: nickname.display,
      p_nickname_key: nickname.key,
      p_room_code: credential.roomCode,
    });
  } catch {
    safeLogger.error("join_room_rpc_failed", {
      errorCode: "join_failed",
      status: "failed",
    });
    throw new JoinRoomError("join_failed");
  }
  if (rpcResult.error) {
    const mapped = mapRpcError(rpcResult.error);
    safeLogger.error("join_room_rpc_failed", {
      errorCode: mapped.code,
      status: "failed",
    });
    throw mapped;
  }

  const row = Array.isArray(rpcResult.data)
    ? (rpcResult.data[0] as JoinRoomRpcRow | undefined)
    : undefined;
  if (
    !row ||
    !UUID_PATTERN.test(row.room_id) ||
    !UUID_PATTERN.test(row.participant_id) ||
    typeof row.member_joined !== "boolean" ||
    !Number.isSafeInteger(row.room_version) ||
    row.room_version < 1
  ) {
    throw new JoinRoomError("join_failed");
  }

  if (row.member_joined) {
    await (dependencies.broadcast ?? broadcastRoomChange)({
      roomId: row.room_id,
      version: row.room_version,
      entity: "member",
      action: "joined",
    }).catch(() => undefined);
  }

  return { roomId: row.room_id, participantId: row.participant_id };
}
