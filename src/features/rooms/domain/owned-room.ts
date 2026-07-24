import type { RoomStatus } from "./room";

export interface OwnedRoomSummary {
  id: string;
  code: string;
  status: RoomStatus;
  createdAt: string;
  lastActivityAt: string;
  expiresAt: string;
}

export const OWNED_ROOM_STATUS_LABELS: Record<RoomStatus, string> = {
  draft: "準備中",
  recognizing: "辨識中",
  reviewing: "待校對",
  open: "開放點餐",
  locked: "已鎖單",
  expired: "已到期",
};

export interface OwnedRoomRow {
  id: string;
  code: string;
  status: RoomStatus;
  created_at: string;
  last_activity_at: string;
  expires_at: string;
}

export function toOwnedRoomSummary(row: OwnedRoomRow): OwnedRoomSummary {
  return {
    id: row.id,
    code: row.code,
    status: row.status,
    createdAt: row.created_at,
    lastActivityAt: row.last_activity_at,
    expiresAt: row.expires_at,
  };
}
