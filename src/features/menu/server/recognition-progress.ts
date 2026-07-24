import { createUserScopedSupabaseClient } from "@/lib/supabase/server";
import type { RoomStatus } from "@/features/rooms/domain/room";

export type HostRecognitionStatus =
  | "queued"
  | "processing"
  | "completed"
  | "failed";

export interface HostRecognitionPage {
  imageId: string;
  jobId: string;
  position: number;
  status: HostRecognitionStatus;
  attempts: number;
}

export interface HostRecognitionProgress {
  roomId: string;
  roomStatus: RoomStatus;
  pages: HostRecognitionPage[];
  allTerminal: boolean;
  reviewReady: boolean;
}

export class RecognitionProgressError extends Error {
  constructor(
    readonly code: "unauthorized" | "not_found" | "query_failed",
    options?: ErrorOptions,
  ) {
    super(code, options);
    this.name = "RecognitionProgressError";
  }
}

interface ImageRow {
  id: string;
  position: number;
}

interface JobRow {
  id: string;
  image_id: string;
  status: HostRecognitionStatus;
  attempt_count: number;
}

function isTerminal(status: HostRecognitionStatus): boolean {
  return status === "completed" || status === "failed";
}

export async function loadRecognitionProgress(
  roomId: string,
): Promise<HostRecognitionProgress> {
  const userSupabase = await createUserScopedSupabaseClient();
  const { data: userData, error: userError } = await userSupabase.auth.getUser();
  if (userError || !userData.user) {
    throw new RecognitionProgressError("unauthorized", { cause: userError });
  }

  const roomResult = await userSupabase
    .from("rooms")
    .select("id, status")
    .eq("id", roomId)
    .maybeSingle();
  if (roomResult.error) {
    throw new RecognitionProgressError("query_failed", {
      cause: roomResult.error,
    });
  }
  if (!roomResult.data) throw new RecognitionProgressError("not_found");

  const [imagesResult, jobsResult] = await Promise.all([
    userSupabase
      .from("menu_images")
      .select("id, position")
      .eq("room_id", roomId)
      .order("position"),
    userSupabase
      .from("recognition_jobs")
      .select("id, image_id, status, attempt_count")
      .eq("room_id", roomId)
      .order("created_at"),
  ]);
  if (imagesResult.error || jobsResult.error) {
    throw new RecognitionProgressError("query_failed", {
      cause: imagesResult.error ?? jobsResult.error,
    });
  }

  const jobsByImage = new Map(
    ((jobsResult.data ?? []) as JobRow[]).map((job) => [job.image_id, job]),
  );
  const pages = ((imagesResult.data ?? []) as ImageRow[]).map((image) => {
    const job = jobsByImage.get(image.id);
    if (!job) throw new RecognitionProgressError("query_failed");
    return {
      imageId: image.id,
      jobId: job.id,
      position: image.position,
      status: job.status,
      attempts: job.attempt_count,
    };
  });
  const allTerminal = pages.length > 0 && pages.every((page) => isTerminal(page.status));

  return {
    roomId,
    roomStatus: roomResult.data.status,
    pages,
    allTerminal,
    reviewReady:
      allTerminal &&
      (roomResult.data.status === "reviewing" || roomResult.data.status === "open"),
  };
}
