import type { MenuSnapshot } from "@/features/menu/domain/menu-snapshot";

export interface RoomMember {
  id: string;
  nickname: string;
  role: "host" | "guest";
  online: boolean;
}

export interface RoomNoticeView {
  id: string;
  kind: "price_changed" | "order_cancelled";
  message: string;
  affectedParticipantId: string | null;
  createdAt: string;
  readAt: string | null;
}

export interface RoomSnapshot extends MenuSnapshot {
  members: RoomMember[];
  orderLines: Array<{
    id: string;
    participantId: string;
    itemId: string;
    selectedOptions: Array<{ groupId: string; optionId: string }>;
    quantity: number;
    unitPriceTwd: number;
    version: number;
  }>;
  notices: RoomNoticeView[];
}
