import { NextResponse } from "next/server";
import { z } from "zod";
import {
  authorizeMenuHost,
  loadMenuReview,
  MenuReviewError,
  saveMenuDraft,
} from "@/features/menu/server/review";
import {
  broadcastRoomCorrection,
  correctOpenMenu,
  CorrectOpenMenuError,
} from "@/features/menu/server/correct-open-menu";
import {
  assertMutationMetadata,
  MENU_MUTATION_MAX_BYTES,
  MutationGuardError,
  mutationGuardResponse,
  readLimitedJson,
} from "@/lib/http/mutation-guard";

const optionSchema = z
  .object({
    id: z.string().uuid(),
    name: z.string().max(200),
    priceDeltaTwd: z.number().int().nonnegative(),
  })
  .strict();

const groupSchema = z
  .object({
    id: z.string().uuid(),
    name: z.string().max(200),
    minSelect: z.number().int().nonnegative(),
    maxSelect: z.number().int().positive(),
    options: z.array(optionSchema).max(100),
  })
  .strict();

const itemSchema = z
  .object({
    id: z.string().uuid(),
    name: z.string().max(200),
    description: z.string().max(2000).nullable(),
    basePriceTwd: z.number().int().nonnegative(),
    optionGroups: z.array(groupSchema).max(100),
  })
  .strict();

const categorySchema = z
  .object({
    id: z.string().uuid(),
    name: z.string().max(200),
    items: z.array(itemSchema).max(1000),
  })
  .strict();

const saveSchema = z
  .object({
    expectedVersion: z.number().int().positive(),
    categories: z.array(categorySchema).max(100),
    resolvedWarnings: z
      .array(
        z
          .object({
            jobId: z.string().uuid(),
            index: z.number().int().nonnegative(),
          })
          .strict(),
      )
      .max(1000),
  })
  .strict();

const correctionSchema = z
  .object({
    expectedVersion: z.number().int().positive(),
    categories: z.array(categorySchema).max(100),
    confirmAffectedLineIds: z.array(z.string().uuid()).max(10_000),
  })
  .strict();

interface RouteContext {
  params: Promise<{ roomId: string }>;
}

function menuNodeCount(value: unknown): number {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    return 0;
  }
  const categories = (value as { categories?: unknown }).categories;
  if (!Array.isArray(categories)) return 0;
  let count = categories.length;
  for (const category of categories) {
    if (category === null || typeof category !== "object") continue;
    const items = (category as { items?: unknown }).items;
    if (!Array.isArray(items)) continue;
    count += items.length;
    for (const item of items) {
      if (item === null || typeof item !== "object") continue;
      const groups = (item as { optionGroups?: unknown }).optionGroups;
      if (!Array.isArray(groups)) continue;
      count += groups.length;
      for (const group of groups) {
        if (group === null || typeof group !== "object") continue;
        const options = (group as { options?: unknown }).options;
        if (Array.isArray(options)) count += options.length;
      }
    }
  }
  return count;
}

function errorResponse(error: unknown) {
  if (error instanceof CorrectOpenMenuError) {
    return NextResponse.json(
      {
        error: { code: error.code },
        ...(error.impact ? { impact: error.impact } : {}),
      },
      { status: error.status },
    );
  }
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
    if (error.code === "stale_version") {
      return NextResponse.json(
        { error: { code: "stale_version" }, draft: error.latestDraft },
        { status: 409 },
      );
    }
    if (error.code === "not_reviewing") {
      return NextResponse.json(
        { error: { code: "room_not_reviewing" } },
        { status: 409 },
      );
    }
    if (error.code === "invalid_menu") {
      return NextResponse.json(
        { error: { code: "invalid_menu_draft" } },
        { status: 422 },
      );
    }
  }
  return NextResponse.json(
    { error: { code: "menu_request_failed" } },
    { status: 500 },
  );
}

export async function GET(_request: Request, context: RouteContext) {
  const { roomId } = await context.params;
  if (!z.string().uuid().safeParse(roomId).success) {
    return NextResponse.json(
      { error: { code: "room_not_found" } },
      { status: 404 },
    );
  }
  try {
    return NextResponse.json(await loadMenuReview(roomId));
  } catch (error) {
    return errorResponse(error);
  }
}

export async function PUT(request: Request, context: RouteContext) {
  const { roomId } = await context.params;
  if (!z.string().uuid().safeParse(roomId).success) {
    return NextResponse.json(
      { error: { code: "room_not_found" } },
      { status: 404 },
    );
  }

  try {
    assertMutationMetadata(request, MENU_MUTATION_MAX_BYTES);
  } catch (error) {
    if (error instanceof MutationGuardError) return mutationGuardResponse(error);
    throw error;
  }

  let authorization;
  try {
    authorization = await authorizeMenuHost(roomId);
  } catch (error) {
    return errorResponse(error);
  }

  let body: unknown;
  try {
    body = await readLimitedJson(request, MENU_MUTATION_MAX_BYTES);
  } catch (error) {
    if (error instanceof MutationGuardError) return mutationGuardResponse(error);
    throw error;
  }
  if (menuNodeCount(body) > 5_000) {
    return NextResponse.json(
      { error: { code: "menu_too_large" } },
      { status: 413 },
    );
  }
  const parsed = saveSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: { code: "invalid_menu_draft" } },
      { status: 400 },
    );
  }

  try {
    const draft = await saveMenuDraft(
      { roomId, ...parsed.data },
      authorization,
    );
    return NextResponse.json({ draft });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function PATCH(request: Request, context: RouteContext) {
  const { roomId } = await context.params;
  if (!z.string().uuid().safeParse(roomId).success) {
    return NextResponse.json(
      { error: { code: "room_not_found" } },
      { status: 404 },
    );
  }

  try {
    assertMutationMetadata(request, MENU_MUTATION_MAX_BYTES);
  } catch (error) {
    if (error instanceof MutationGuardError) return mutationGuardResponse(error);
    throw error;
  }

  let authorization;
  try {
    authorization = await authorizeMenuHost(roomId);
  } catch (error) {
    return errorResponse(error);
  }

  let body: unknown;
  try {
    body = await readLimitedJson(request, MENU_MUTATION_MAX_BYTES);
  } catch (error) {
    if (error instanceof MutationGuardError) return mutationGuardResponse(error);
    throw error;
  }
  if (menuNodeCount(body) > 5_000) {
    return NextResponse.json(
      { error: { code: "menu_too_large" } },
      { status: 413 },
    );
  }
  const parsed = correctionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: { code: "invalid_menu_correction" } },
      { status: 400 },
    );
  }

  try {
    return NextResponse.json(
      await correctOpenMenu(
        {
          roomId,
          hostId: authorization.hostId,
          ...parsed.data,
        },
        { broadcast: broadcastRoomCorrection },
      ),
    );
  } catch (error) {
    return errorResponse(error);
  }
}
