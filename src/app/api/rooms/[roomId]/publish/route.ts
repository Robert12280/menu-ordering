import { NextResponse } from "next/server";
import { z } from "zod";
import {
  authorizeMenuHost,
  MenuReviewError,
  publishRoom,
} from "@/features/menu/server/review";
import {
  assertMutationMetadata,
  MutationGuardError,
  mutationGuardResponse,
  readLimitedJson,
  SMALL_MUTATION_MAX_BYTES,
} from "@/lib/http/mutation-guard";

const publishSchema = z
  .object({ expectedVersion: z.number().int().positive() })
  .strict();

interface RouteContext {
  params: Promise<{ roomId: string }>;
}

function publicationError(error: unknown) {
  if (error instanceof MenuReviewError) {
    const mappings: Partial<
      Record<
        MenuReviewError["code"],
        { status: number; responseCode: string }
      >
    > = {
      unauthorized: { status: 401, responseCode: "unauthorized" },
      not_found: { status: 404, responseCode: "room_not_found" },
      stale_version: { status: 409, responseCode: "stale_version" },
      not_reviewing: { status: 409, responseCode: "room_not_reviewing" },
      invalid_menu: { status: 422, responseCode: "invalid_menu" },
    };
    const mapping = mappings[error.code];
    if (mapping) {
      return NextResponse.json(
        { error: { code: mapping.responseCode } },
        { status: mapping.status },
      );
    }
  }
  return NextResponse.json(
    { error: { code: "publish_failed" } },
    { status: 500 },
  );
}

export async function POST(request: Request, context: RouteContext) {
  const { roomId } = await context.params;
  if (!z.string().uuid().safeParse(roomId).success) {
    return NextResponse.json(
      { error: { code: "room_not_found" } },
      { status: 404 },
    );
  }
  try {
    assertMutationMetadata(request, SMALL_MUTATION_MAX_BYTES);
  } catch (error) {
    if (error instanceof MutationGuardError) return mutationGuardResponse(error);
    throw error;
  }
  let authorization;
  try {
    authorization = await authorizeMenuHost(roomId);
  } catch (error) {
    return publicationError(error);
  }
  let body: unknown;
  try {
    body = await readLimitedJson(request, SMALL_MUTATION_MAX_BYTES);
  } catch (error) {
    if (error instanceof MutationGuardError) return mutationGuardResponse(error);
    throw error;
  }
  const parsed = publishSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: { code: "invalid_publish_request" } },
      { status: 400 },
    );
  }

  try {
    return NextResponse.json(
      await publishRoom({
        roomId,
        expectedVersion: parsed.data.expectedVersion,
      }, authorization),
    );
  } catch (error) {
    return publicationError(error);
  }
}
