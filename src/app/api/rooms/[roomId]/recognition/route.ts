import { NextResponse } from "next/server";
import { z } from "zod";
import {
  loadRecognitionProgress,
  RecognitionProgressError,
} from "@/features/menu/server/recognition-progress";

interface RouteContext {
  params: Promise<{ roomId: string }>;
}

function safeError(error: unknown) {
  if (error instanceof RecognitionProgressError) {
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
  }
  return NextResponse.json(
    { error: { code: "recognition_progress_failed" } },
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
    return NextResponse.json(await loadRecognitionProgress(roomId));
  } catch (error) {
    return safeError(error);
  }
}
