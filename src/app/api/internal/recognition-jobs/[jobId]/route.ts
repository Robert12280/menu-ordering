import { NextResponse } from "next/server";
import { z } from "zod";
import { processRecognitionJob } from "@/features/menu/server/jobs";
import { readServerEnv } from "@/lib/env/server";

interface RouteContext {
  params: Promise<{ jobId: string }>;
}

function constantTimeEqual(actual: string, expected: string): boolean {
  let difference = actual.length ^ expected.length;
  for (let index = 0; index < expected.length; index += 1) {
    difference |= expected.charCodeAt(index) ^ (actual.charCodeAt(index) || 0);
  }
  return difference === 0;
}

export async function POST(request: Request, context: RouteContext) {
  let expectedSecret: string;
  try {
    expectedSecret = readServerEnv().RECOGNITION_WORKER_SECRET;
  } catch {
    return NextResponse.json({ outcome: "retryable" }, { status: 503 });
  }
  if (
    !constantTimeEqual(
      request.headers.get("x-recognition-worker-secret") ?? "",
      expectedSecret,
    )
  ) {
    return NextResponse.json(
      { error: { code: "unauthorized" } },
      { status: 401 },
    );
  }

  const { jobId } = await context.params;
  if (!z.string().uuid().safeParse(jobId).success) {
    return NextResponse.json(
      { error: { code: "job_not_found" } },
      { status: 404 },
    );
  }

  try {
    const result = await processRecognitionJob(jobId);
    return NextResponse.json({ outcome: result.outcome });
  } catch {
    return NextResponse.json({ outcome: "retryable" }, { status: 503 });
  }
}
