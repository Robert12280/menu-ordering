import type { MenuSnapshot } from "@/features/menu/domain/menu-snapshot";
import type { OrderLineView } from "@/features/orders/domain/order";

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
  itemId?: string;
  itemName?: string;
  orderLineId?: string;
  previousUnitPriceTwd?: number;
  unitPriceTwd?: number | null;
  createdAt: string;
  readAt: string | null;
}

export interface RoomSnapshot extends MenuSnapshot {
  currentParticipantId: string;
  members: RoomMember[];
  orderLines: OrderLineView[];
  notices: RoomNoticeView[];
}
