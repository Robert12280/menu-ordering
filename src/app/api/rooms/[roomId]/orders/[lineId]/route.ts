import { NextResponse } from "next/server";
import { z } from "zod";
import {
  OrderMutationError,
  removeOrderLine,
} from "@/features/orders/server/orders";
import {
  assertMutationMetadata,
  MutationGuardError,
  mutationGuardResponse,
  readLimitedJson,
  SMALL_MUTATION_MAX_BYTES,
} from "@/lib/http/mutation-guard";

const deleteOrderSchema = z
  .object({
    mutationId: z.string().uuid(),
    expectedVersion: z.number().int().positive(),
  })
  .strict();

interface RouteContext {
  params: Promise<{ roomId: string; lineId: string }>;
}

function orderErrorResponse(error: unknown) {
  if (error instanceof OrderMutationError) {
    const mappings: Partial<
      Record<OrderMutationError["code"], { status: number; responseCode: string }>
    > = {
      unauthorized: { status: 401, responseCode: "unauthorized" },
      forbidden: { status: 403, responseCode: "forbidden" },
      not_found: { status: 404, responseCode: "order_not_found" },
      invalid_order: { status: 400, responseCode: "invalid_order" },
      locked: { status: 423, responseCode: "room_locked" },
    };
    if (error.code === "stale_version") {
      return NextResponse.json(
        error.latestLine
          ? { error: { code: "stale_version" }, line: error.latestLine }
          : { error: { code: "stale_version" } },
        { status: 409 },
      );
    }
    const mapping = mappings[error.code];
    if (mapping) {
      return NextResponse.json(
        { error: { code: mapping.responseCode } },
        { status: mapping.status },
      );
    }
  }
  return NextResponse.json(
    { error: { code: "order_request_failed" } },
    { status: 500 },
  );
}

export async function DELETE(request: Request, context: RouteContext) {
  const { roomId, lineId } = await context.params;
  if (
    !z.string().uuid().safeParse(roomId).success ||
    !z.string().uuid().safeParse(lineId).success
  ) {
    return NextResponse.json(
      { error: { code: "order_not_found" } },
      { status: 404 },
    );
  }
  try {
    assertMutationMetadata(request, SMALL_MUTATION_MAX_BYTES);
  } catch (error) {
    if (error instanceof MutationGuardError) return mutationGuardResponse(error);
    throw error;
  }

  let body: unknown;
  try {
    body = await readLimitedJson(request, SMALL_MUTATION_MAX_BYTES);
  } catch (error) {
    if (error instanceof MutationGuardError) return mutationGuardResponse(error);
    throw error;
  }
  const parsed = deleteOrderSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: { code: "invalid_order_request" } },
      { status: 400 },
    );
  }

  try {
    return NextResponse.json({
      deleted: await removeOrderLine({ roomId, lineId, ...parsed.data }),
    });
  } catch (error) {
    return orderErrorResponse(error);
  }
}
