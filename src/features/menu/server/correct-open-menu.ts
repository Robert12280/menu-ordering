import { z } from "zod";
import type { MenuDraftCategory } from "../domain/menu-draft";
import {
  broadcastRoomChange,
  type RoomChangeBroadcast,
} from "@/features/realtime/server/broadcast-room-change";
import { safeLogger } from "@/lib/observability/safe-logger";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/server";
import type { Json } from "@/types/database";

export type CorrectOpenMenuErrorCode =
  | "forbidden"
  | "not_open"
  | "stale_version"
  | "invalid_menu"
  | "confirmation_required"
  | "correction_failed";

export interface CorrectionImpactLine {
  lineId: string;
  participantId: string;
  itemId: string;
  itemName: string;
  kind: "price_changed" | "order_cancelled";
  previousUnitPriceTwd: number;
  unitPriceTwd: number | null;
}

export interface CorrectionImpact {
  affectedLines: CorrectionImpactLine[];
}

export class CorrectOpenMenuError extends Error {
  readonly status: number;

  constructor(
    public readonly code: CorrectOpenMenuErrorCode,
    public readonly impact?: CorrectionImpact,
    options?: ErrorOptions,
  ) {
    super(code, options);
    this.name = "CorrectOpenMenuError";
    this.status =
      code === "forbidden"
        ? 403
        : code === "invalid_menu"
          ? 422
          : code === "correction_failed"
            ? 500
            : 409;
  }
}

export interface CorrectOpenMenuCommand {
  roomId: string;
  hostId: string;
  expectedVersion: number;
  categories: MenuDraftCategory[];
  confirmAffectedLineIds?: string[];
}

export type RoomCorrectionBroadcast = RoomChangeBroadcast & {
  entity: "menu";
  action: "corrected";
};

export interface CorrectOpenMenuDependencies {
  broadcast?: (event: RoomCorrectionBroadcast) => Promise<void>;
}

export const broadcastRoomCorrection = broadcastRoomChange;

const impactLineSchema = z.object({
  lineId: z.string().uuid(),
  participantId: z.string().uuid(),
  itemId: z.string().uuid(),
  itemName: z.string(),
  kind: z.enum(["price_changed", "order_cancelled"]),
  previousUnitPriceTwd: z.number().int().nonnegative(),
  unitPriceTwd: z.number().int().nonnegative().nullable(),
});

const impactSchema = z.object({ affectedLines: z.array(impactLineSchema) });

const correctedResultSchema = z.object({
  outcome: z.literal("corrected"),
  roomVersion: z.number().int().positive(),
  draft: z.object({
    version: z.number().int().positive(),
    categories: z.array(z.unknown()),
    warnings: z.array(z.unknown()),
  }),
  impact: impactSchema,
});

const confirmationResultSchema = z.object({
  outcome: z.literal("confirmation_required"),
  roomVersion: z.number().int().nonnegative(),
  impact: impactSchema,
});

const correctionResultSchema = z.discriminatedUnion("outcome", [
  correctedResultSchema,
  confirmationResultSchema,
]);

export type CorrectOpenMenuResult = z.infer<typeof correctedResultSchema> & {
  draft: {
    version: number;
    categories: MenuDraftCategory[];
    warnings: [];
  };
};

function rpcError(error: { code?: string } | null): CorrectOpenMenuError {
  if (error?.code === "42501") return new CorrectOpenMenuError("forbidden");
  if (error?.code === "P2010") return new CorrectOpenMenuError("not_open");
  if (error?.code === "P2011" || error?.code === "40001") {
    return new CorrectOpenMenuError("stale_version");
  }
  if (error?.code === "22023" || error?.code === "P2012") {
    return new CorrectOpenMenuError("invalid_menu");
  }
  return new CorrectOpenMenuError("correction_failed");
}

export async function correctOpenMenu(
  command: CorrectOpenMenuCommand,
  dependencies: CorrectOpenMenuDependencies = {},
): Promise<CorrectOpenMenuResult> {
  const supabase = createServiceRoleSupabaseClient();
  let result: { data: unknown; error: { code?: string } | null };
  try {
    result = await supabase.rpc("correct_open_menu", {
      p_room_id: command.roomId,
      p_host_user_id: command.hostId,
      p_expected_version: command.expectedVersion,
      p_categories: command.categories as unknown as Json,
      p_confirm_affected_line_ids: command.confirmAffectedLineIds ?? [],
    });
  } catch (error) {
    safeLogger.error("correct_open_menu_failed", {
      roomId: command.roomId,
      errorCode: "correction_failed",
      status: "failed",
    });
    throw new CorrectOpenMenuError("correction_failed", undefined, {
      cause: error,
    });
  }
  if (result.error) {
    const mapped = rpcError(result.error);
    safeLogger.error("correct_open_menu_failed", {
      roomId: command.roomId,
      errorCode: mapped.code,
      status: "failed",
    });
    throw mapped;
  }

  const parsed = correctionResultSchema.safeParse(result.data);
  if (!parsed.success) {
    safeLogger.error("correct_open_menu_failed", {
      roomId: command.roomId,
      errorCode: "correction_failed",
      status: "failed",
    });
    throw new CorrectOpenMenuError("correction_failed");
  }
  if (parsed.data.outcome === "confirmation_required") {
    throw new CorrectOpenMenuError(
      "confirmation_required",
      parsed.data.impact,
    );
  }

  await (dependencies.broadcast ?? broadcastRoomCorrection)({
    roomId: command.roomId,
    version: parsed.data.roomVersion,
    entity: "menu",
    action: "corrected",
  }).catch(() => undefined);

  return parsed.data as CorrectOpenMenuResult;
}
