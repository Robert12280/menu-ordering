import { NextResponse } from "next/server";
import { z } from "zod";
import {
  loadMenuReview,
  MenuReviewError,
  saveMenuDraft,
} from "@/features/menu/server/review";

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

interface RouteContext {
  params: Promise<{ roomId: string }>;
}

function errorResponse(error: unknown) {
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
  const parsed = saveSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: { code: "invalid_menu_draft" } },
      { status: 400 },
    );
  }

  try {
    const draft = await saveMenuDraft({ roomId, ...parsed.data });
    return NextResponse.json({ draft });
  } catch (error) {
    return errorResponse(error);
  }
}
