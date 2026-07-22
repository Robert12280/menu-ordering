import { z } from "zod";
import {
  canonicalizeOptions,
  type OrderLineInput,
  type OrderLineView,
} from "../domain/order";
import {
  broadcastRoomChange,
  type RoomChangeBroadcaster,
} from "@/features/realtime/server/broadcast-room-change";
import { createUserScopedSupabaseClient } from "@/lib/supabase/server";

export type OrderMutationErrorCode =
  | "unauthorized"
  | "forbidden"
  | "not_found"
  | "locked"
  | "stale_version"
  | "invalid_order"
  | "mutation_failed";

export class OrderMutationError extends Error {
  constructor(
    public readonly code: OrderMutationErrorCode,
    public readonly latestLine?: OrderLineView,
    options?: ErrorOptions,
  ) {
    super(code, options);
    this.name = "OrderMutationError";
  }
}

export interface SaveOrderLineInput extends OrderLineInput {
  roomId: string;
}

export interface RemoveOrderLineInput {
  roomId: string;
  lineId: string;
  mutationId: string;
  expectedVersion: number;
}

export interface OrderLineDeletion {
  orderLineId: string;
  participantId: string;
  version: number;
}

const orderLineSchema = z.object({
  id: z.string().uuid(),
  participantId: z.string().uuid(),
  itemId: z.string().uuid(),
  quantity: z.number().int().min(1).max(99),
  unitPriceTwd: z.number().int().nonnegative(),
  version: z.number().int().positive(),
  options: z.array(
    z.object({ optionGroupId: z.string().uuid(), optionId: z.string().uuid() }),
  ),
});

const upsertResultSchema = z.object({
  outcome: z.literal("upserted"),
  roomVersion: z.number().int().positive(),
  line: orderLineSchema,
});

const staleResultSchema = z.object({
  outcome: z.literal("stale"),
  line: orderLineSchema,
});

const upsertMutationResultSchema = z.discriminatedUnion("outcome", [
  upsertResultSchema,
  staleResultSchema,
]);

const deleteResultSchema = z.object({
  outcome: z.literal("deleted"),
  roomVersion: z.number().int().positive(),
  orderLineId: z.string().uuid(),
  participantId: z.string().uuid(),
  version: z.number().int().positive(),
});

const deleteMutationResultSchema = z.discriminatedUnion("outcome", [
  deleteResultSchema,
  staleResultSchema,
]);

function toOrderLineView(line: z.infer<typeof orderLineSchema>): OrderLineView {
  return {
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
  };
}

function mapRpcError(error: { code?: string } | null) {
  const code = error?.code;
  if (code === "42501") return new OrderMutationError("unauthorized");
  if (code === "P2001" || code === "P2007") {
    return new OrderMutationError("forbidden");
  }
  if (code === "P2006") return new OrderMutationError("not_found");
  if (code === "P2002") return new OrderMutationError("locked");
  if (code === "P2003") return new OrderMutationError("mutation_failed");
  if (code === "P2004" || code === "P2005" || code === "P2009") {
    return new OrderMutationError("invalid_order");
  }
  return new OrderMutationError("mutation_failed");
}

async function requireAuthenticatedUser() {
  const supabase = await createUserScopedSupabaseClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) throw new OrderMutationError("unauthorized");
  return supabase;
}

export async function saveOrderLine(
  input: SaveOrderLineInput,
  dependencies: { broadcast?: RoomChangeBroadcaster } = {},
): Promise<OrderLineView> {
  const supabase = await requireAuthenticatedUser();
  let result: { data: unknown; error: { code?: string; details?: string } | null };
  try {
    result = await supabase.rpc("upsert_order_line", {
      p_room_id: input.roomId,
      p_item_id: input.itemId,
      p_option_ids: canonicalizeOptions(input.selectedOptions).map(
        (option) => option.optionId,
      ),
      p_quantity: input.quantity,
      p_expected_version: input.expectedVersion ?? 0,
      p_mutation_id: input.mutationId,
    });
  } catch (error) {
    throw new OrderMutationError("mutation_failed", undefined, { cause: error });
  }
  if (result.error) throw mapRpcError(result.error);

  const parsed = upsertMutationResultSchema.safeParse(result.data);
  if (!parsed.success) throw new OrderMutationError("mutation_failed");
  if (parsed.data.outcome === "stale") {
    throw new OrderMutationError(
      "stale_version",
      toOrderLineView(parsed.data.line),
    );
  }
  await (dependencies.broadcast ?? broadcastRoomChange)({
    roomId: input.roomId,
    version: parsed.data.roomVersion,
    entity: "order",
    action: "upserted",
  }).catch(() => undefined);
  return toOrderLineView(parsed.data.line);
}

export async function removeOrderLine(
  input: RemoveOrderLineInput,
  dependencies: { broadcast?: RoomChangeBroadcaster } = {},
): Promise<OrderLineDeletion> {
  const supabase = await requireAuthenticatedUser();
  let result: { data: unknown; error: { code?: string; details?: string } | null };
  try {
    result = await supabase.rpc("delete_order_line", {
      p_room_id: input.roomId,
      p_order_line_id: input.lineId,
      p_expected_version: input.expectedVersion,
      p_mutation_id: input.mutationId,
    });
  } catch (error) {
    throw new OrderMutationError("mutation_failed", undefined, { cause: error });
  }
  if (result.error) throw mapRpcError(result.error);

  const parsed = deleteMutationResultSchema.safeParse(result.data);
  if (!parsed.success) throw new OrderMutationError("mutation_failed");
  if (parsed.data.outcome === "stale") {
    throw new OrderMutationError(
      "stale_version",
      toOrderLineView(parsed.data.line),
    );
  }
  await (dependencies.broadcast ?? broadcastRoomChange)({
    roomId: input.roomId,
    version: parsed.data.roomVersion,
    entity: "order",
    action: "deleted",
  }).catch(() => undefined);
  return {
    orderLineId: parsed.data.orderLineId,
    participantId: parsed.data.participantId,
    version: parsed.data.version,
  };
}
