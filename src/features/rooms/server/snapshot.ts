import { z } from "zod";
import type { RoomSnapshot } from "../domain/room-snapshot";
import { createUserScopedSupabaseClient } from "@/lib/supabase/server";

const roomStatusSchema = z.enum([
  "draft",
  "recognizing",
  "reviewing",
  "open",
  "locked",
  "expired",
]);

const expiredRoomDocumentSchema = z.object({
  room: z.object({ status: z.literal("expired") }),
});

const menuOptionSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  priceDeltaTwd: z.number().int().nonnegative(),
  position: z.number().int().nonnegative(),
});

const menuOptionGroupSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  minSelect: z.number().int().nonnegative(),
  maxSelect: z.number().int().nonnegative(),
  position: z.number().int().nonnegative(),
  options: z.array(menuOptionSchema),
});

const menuItemSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  description: z.string().nullable(),
  basePriceTwd: z.number().int().nonnegative(),
  position: z.number().int().nonnegative(),
  optionGroups: z.array(menuOptionGroupSchema),
});

const menuCategorySchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  position: z.number().int().nonnegative(),
  items: z.array(menuItemSchema),
});

const roomSnapshotRpcSchema = z.object({
  schemaVersion: z.literal(1),
  room: z.object({
    id: z.string().uuid(),
    status: roomStatusSchema,
    currency: z.string(),
    version: z.number().int().nonnegative(),
    menuVersion: z.number().int().nonnegative(),
    lockedAt: z.string().nullable(),
    expiresAt: z.string(),
  }),
  menu: z.object({
    schemaVersion: z.literal(1),
    roomId: z.string().uuid(),
    version: z.number().int().nonnegative(),
    status: roomStatusSchema,
    categories: z.array(menuCategorySchema),
  }),
  currentParticipantId: z.string().uuid(),
  participants: z.array(
    z.object({
      id: z.string().uuid(),
      nickname: z.string(),
      role: z.enum(["host", "guest"]),
      createdAt: z.string(),
    }),
  ),
  orderLines: z.array(
    z.object({
      id: z.string().uuid(),
      participantId: z.string().uuid(),
      itemId: z.string().uuid(),
      quantity: z.number().int().min(1).max(99),
      unitPriceTwd: z.number().int().nonnegative(),
      version: z.number().int().positive(),
      options: z.array(
        z.object({
          optionGroupId: z.string().uuid(),
          optionId: z.string().uuid(),
        }),
      ),
    }),
  ),
  notices: z.array(
    z.object({
      id: z.string().uuid(),
      type: z.enum(["price_changed", "order_cancelled"]),
      affectedParticipantId: z.string().uuid().nullable(),
      payload: z.object({
        message: z.string().optional(),
        itemId: z.string().uuid().optional(),
        itemName: z.string().optional(),
        orderLineId: z.string().uuid().optional(),
        previousUnitPriceTwd: z.number().int().nonnegative().optional(),
        unitPriceTwd: z.number().int().nonnegative().nullable().optional(),
      }),
      createdAt: z.string(),
      readAt: z.string().nullable(),
    }),
  ),
});

export interface RoomSnapshotDocument {
  snapshot: RoomSnapshot;
  lockedAt: string | null;
  expiresAt: string;
}

export type RoomSnapshotErrorCode =
  | "unauthorized"
  | "forbidden"
  | "not_found"
  | "expired"
  | "invalid_snapshot"
  | "snapshot_failed";

export class RoomSnapshotError extends Error {
  constructor(readonly code: RoomSnapshotErrorCode) {
    super(code);
    this.name = "RoomSnapshotError";
  }
}

export interface MarkRoomNoticeReadInput {
  roomId: string;
  noticeId: string;
}

const markNoticeReadResultSchema = z.object({
  outcome: z.literal("read"),
  noticeId: z.string().uuid(),
  readAt: z.string(),
});

function byPosition<T extends { position: number }>(left: T, right: T) {
  return left.position - right.position;
}

function noticeMessage(
  type: "price_changed" | "order_cancelled",
  payload: { message?: string },
) {
  if (payload.message) return payload.message;
  return type === "price_changed" ? "價格已變更" : "訂單已取消";
}

function mapRpcError(error: { code?: string } | null): RoomSnapshotError {
  if (error?.code === "42501") return new RoomSnapshotError("unauthorized");
  if (error?.code === "P2001") return new RoomSnapshotError("forbidden");
  if (error?.code === "P2006") return new RoomSnapshotError("not_found");
  return new RoomSnapshotError("snapshot_failed");
}

export async function getRoomSnapshot(roomId: string): Promise<RoomSnapshot> {
  const supabase = await createUserScopedSupabaseClient();
  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError || !userData.user) {
    throw new RoomSnapshotError("unauthorized");
  }

  let rpcResult: { data: unknown; error: { code?: string } | null };
  try {
    rpcResult = await supabase.rpc("room_snapshot", { p_room_id: roomId });
  } catch {
    throw new RoomSnapshotError("snapshot_failed");
  }
  if (rpcResult.error) throw mapRpcError(rpcResult.error);
  if (expiredRoomDocumentSchema.safeParse(rpcResult.data).success) {
    throw new RoomSnapshotError("expired");
  }

  const document = parseRoomSnapshotDocument(rpcResult.data);
  return document.snapshot;
}

export function parseRoomSnapshotDocument(data: unknown): RoomSnapshotDocument {
  const parsed = roomSnapshotRpcSchema.safeParse(data);
  if (!parsed.success) throw new RoomSnapshotError("invalid_snapshot");

  const snapshot: RoomSnapshot = {
    schemaVersion: parsed.data.menu.schemaVersion,
    roomId: parsed.data.room.id,
    version: parsed.data.room.version,
    status: parsed.data.room.status,
    currentParticipantId: parsed.data.currentParticipantId,
    categories: parsed.data.menu.categories
      .sort(byPosition)
      .map((category) => ({
        ...category,
        items: category.items.sort(byPosition).map((item) => ({
          ...item,
          optionGroups: item.optionGroups.sort(byPosition).map((group) => ({
            ...group,
            options: group.options.sort(byPosition),
          })),
        })),
      })),
    members: parsed.data.participants.map((participant) => ({
      id: participant.id,
      nickname: participant.nickname,
      role: participant.role,
      online: false,
    })),
    orderLines: parsed.data.orderLines.map((line) => ({
      id: line.id,
      participantId: line.participantId,
      itemId: line.itemId,
      selectedOptions: line.options.map((option) => ({
        groupId: option.optionGroupId,
        optionId: option.optionId,
      })),
      quantity: line.quantity,
      unitPriceTwd: line.unitPriceTwd,
      version: line.version,
    })),
    notices: parsed.data.notices.map((notice) => ({
      id: notice.id,
      kind: notice.type,
      message: noticeMessage(notice.type, notice.payload),
      affectedParticipantId: notice.affectedParticipantId,
      ...(notice.payload.itemId ? { itemId: notice.payload.itemId } : {}),
      ...(notice.payload.itemName ? { itemName: notice.payload.itemName } : {}),
      ...(notice.payload.orderLineId
        ? { orderLineId: notice.payload.orderLineId }
        : {}),
      ...(notice.payload.previousUnitPriceTwd !== undefined
        ? { previousUnitPriceTwd: notice.payload.previousUnitPriceTwd }
        : {}),
      ...(notice.payload.unitPriceTwd !== undefined
        ? { unitPriceTwd: notice.payload.unitPriceTwd }
        : {}),
      createdAt: notice.createdAt,
      readAt: notice.readAt,
    })),
  };

  return {
    snapshot,
    lockedAt: parsed.data.room.lockedAt,
    expiresAt: parsed.data.room.expiresAt,
  };
}

export async function markRoomNoticeRead(
  input: MarkRoomNoticeReadInput,
): Promise<{ readAt: string }> {
  const supabase = await createUserScopedSupabaseClient();
  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError || !userData.user) {
    throw new RoomSnapshotError("unauthorized");
  }

  let result: { data: unknown; error: { code?: string } | null };
  try {
    result = await supabase.rpc("mark_room_notice_read", {
      p_room_id: input.roomId,
      p_notice_id: input.noticeId,
    });
  } catch {
    throw new RoomSnapshotError("snapshot_failed");
  }
  if (result.error) throw mapRpcError(result.error);

  const parsed = markNoticeReadResultSchema.safeParse(result.data);
  if (!parsed.success || parsed.data.noticeId !== input.noticeId) {
    throw new RoomSnapshotError("snapshot_failed");
  }
  return { readAt: parsed.data.readAt };
}
