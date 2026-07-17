import { NextResponse } from "next/server";
import { z } from "zod";
import {
  authorizeMenuHost,
  MenuReviewError,
  rotateRoomInvite,
} from "@/features/menu/server/review";
import {
  assertMutationMetadata,
  MutationGuardError,
  mutationGuardResponse,
  readLimitedJson,
  SMALL_MUTATION_MAX_BYTES,
} from "@/lib/http/mutation-guard";

const rotateSchema = z.object({}).strict();

interface RouteContext {
  params: Promise<{ roomId: string }>;
}

function accessError(error: unknown) {
  if (error instanceof MenuReviewError) {
    if (error.code === "unauthorized") {
      return NextResponse.json(
        { error: { code: "unauthorized" } },
        { status: 401 },
      );
    }
    if (error.code === "not_found") {
      return NextResponse.json(
        { error: { code: "room_not_found" } },
        { status: 404 },
      );
    }
    if (error.code === "not_reviewing") {
      return NextResponse.json(
        { error: { code: "room_not_open" } },
        { status: 409 },
      );
    }
  }
  return NextResponse.json(
    { error: { code: "rotate_failed" } },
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
    return accessError(error);
  }
  let body: unknown;
  try {
    body = await readLimitedJson(request, SMALL_MUTATION_MAX_BYTES);
  } catch (error) {
    if (error instanceof MutationGuardError) return mutationGuardResponse(error);
    throw error;
  }
  if (!rotateSchema.safeParse(body).success) {
    return NextResponse.json(
      { error: { code: "invalid_rotate_request" } },
      { status: 400 },
    );
  }
  try {
    return NextResponse.json(await rotateRoomInvite(authorization));
  } catch (error) {
    return accessError(error);
  }
}
