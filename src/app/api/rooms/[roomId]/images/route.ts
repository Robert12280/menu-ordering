import { NextResponse } from "next/server";
import { z } from "zod";
import {
  ImagePolicyError,
  MAX_LONG_EDGE,
  MAX_NORMALIZED_BYTES,
  SUPPORTED_IMAGE_TYPES,
  validateRoomImageCount,
  validateSourceImage,
} from "@/features/menu/domain/image-policy";
import { enqueueRecognition } from "@/features/menu/server/jobs";
import { safeLogger } from "@/lib/observability/safe-logger";
import {
  createServiceRoleSupabaseClient,
  createUserScopedSupabaseClient,
} from "@/lib/supabase/server";
import {
  assertMutationMetadata,
  MutationGuardError,
  mutationGuardResponse,
  readLimitedJson,
  SMALL_MUTATION_MAX_BYTES,
} from "@/lib/http/mutation-guard";

const normalizedMetadataSchema = z.object({
  mimeType: z.literal("image/webp"),
  byteSize: z.number().int().positive().max(MAX_NORMALIZED_BYTES),
  width: z.number().int().positive().max(MAX_LONG_EDGE),
  height: z.number().int().positive().max(MAX_LONG_EDGE),
});

const prepareSchema = normalizedMetadataSchema.extend({
  action: z.literal("prepare"),
  sourceMimeType: z.enum(SUPPORTED_IMAGE_TYPES),
  sourceByteSize: z.number().int().positive(),
}).strict();

const confirmSchema = normalizedMetadataSchema.extend({
  action: z.literal("confirm"),
  imageId: z.string().uuid(),
}).strict();

const confirmIdentitySchema = z.object({
  action: z.literal("confirm"),
  imageId: z.string().uuid(),
});

const abortSchema = z.object({
  action: z.literal("abort"),
  imageId: z.string().uuid(),
}).strict();

interface RouteContext {
  params: Promise<{ roomId: string }>;
}

interface AtomicUploadRow {
  image_id: string;
  job_id: string;
  position: number;
  status: "queued";
}

function errorResponse(code: string, status: number) {
  return NextResponse.json({ error: { code } }, { status });
}

function reservationDiagnosticCode(code: unknown) {
  if (code === "PGRST202") return "postgrest_schema_cache";
  if (code === "PGRST000" || code === "PGRST001" || code === "PGRST002") {
    return "postgrest_connection";
  }
  if (code === "42501") return "permission_denied";
  if (code === "22023") return "invalid_room_state";
  if (code === "P0001" || code === "23505") return "reservation_rejected";
  return "database_error";
}

async function verifiedHostId(
  supabase: Awaited<ReturnType<typeof createUserScopedSupabaseClient>>,
  roomId: string,
) {
  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError || !userData.user) return null;
  const { data, error } = await supabase
    .from("rooms")
    .select("id")
    .eq("id", roomId)
    .maybeSingle();
  if (error || data?.id !== roomId) return null;
  return userData.user.id;
}

async function activeImageCount(
  supabase: Awaited<ReturnType<typeof createUserScopedSupabaseClient>>,
  roomId: string,
) {
  const { count, error } = await supabase
    .from("menu_images")
    .select("id", { count: "exact", head: true })
    .eq("room_id", roomId);
  if (error || count === null) return null;
  return count;
}

async function abortPreparedUpload(
  serviceSupabase: ReturnType<typeof createServiceRoleSupabaseClient>,
  roomId: string,
  hostUserId: string,
  imageId: string,
) {
  const { data, error } = await serviceSupabase.rpc(
    "abort_menu_image_upload",
    {
      p_room_id: roomId,
      p_host_user_id: hostUserId,
      p_image_id: imageId,
    },
  );
  if (error || data !== true) {
    return { aborted: false, error };
  }

  const storagePath = `${roomId}/${imageId}`;
  const cleanup = await serviceSupabase.storage
    .from("menu-images")
    .remove([storagePath]);
  const cleanupError = cleanup.error;
  if (
    cleanupError &&
    cleanupError.status !== 404 &&
    cleanupError.statusCode !== "not_found" &&
    !cleanupError.message.toLowerCase().includes("not found")
  ) {
    return { aborted: true, error: cleanupError };
  }
  return { aborted: true, error: null };
}

export async function POST(request: Request, context: RouteContext) {
  const { roomId } = await context.params;
  if (!z.string().uuid().safeParse(roomId).success) {
    return errorResponse("room_not_found", 404);
  }

  try {
    assertMutationMetadata(request, SMALL_MUTATION_MAX_BYTES);
  } catch (error) {
    if (error instanceof MutationGuardError) return mutationGuardResponse(error);
    throw error;
  }

  let rawBody: unknown;
  try {
    rawBody = await readLimitedJson(request, SMALL_MUTATION_MAX_BYTES);
  } catch (error) {
    if (error instanceof MutationGuardError) return mutationGuardResponse(error);
    return errorResponse("invalid_normalized_image", 400);
  }

  const action =
    typeof rawBody === "object" && rawBody !== null
      ? Reflect.get(rawBody, "action")
      : undefined;
  const userSupabase = await createUserScopedSupabaseClient();

  if (action === "prepare") {
    const parsed = prepareSchema.safeParse(rawBody);
    if (!parsed.success) {
      const rawRecord = rawBody as Record<string, unknown>;
      const sourceMimeType = rawRecord.sourceMimeType;
      const sourceByteSize = rawRecord.sourceByteSize;
      try {
        validateSourceImage({
          type: typeof sourceMimeType === "string" ? sourceMimeType : "",
          size: typeof sourceByteSize === "number" ? sourceByteSize : 0,
        });
      } catch (error) {
        if (error instanceof ImagePolicyError) {
          return errorResponse(error.code, 400);
        }
      }
      return errorResponse("invalid_normalized_image", 400);
    }

    try {
      validateSourceImage({
        type: parsed.data.sourceMimeType,
        size: parsed.data.sourceByteSize,
      });
    } catch (error) {
      if (error instanceof ImagePolicyError) {
        return errorResponse(error.code, 400);
      }
      return errorResponse("invalid_normalized_image", 400);
    }

    const hostUserId = await verifiedHostId(userSupabase, roomId);
    if (!hostUserId) {
      return errorResponse("room_not_found", 404);
    }
    const count = await activeImageCount(userSupabase, roomId);
    if (count === null) {
      return errorResponse("image_preflight_failed", 500);
    }
    try {
      validateRoomImageCount(count);
    } catch {
      return errorResponse("room_image_limit", 409);
    }

    const imageId = crypto.randomUUID();
    const storagePath = `${roomId}/${imageId}`;
    const serviceSupabase = createServiceRoleSupabaseClient();
    const { data: reservedPath, error: reservationError } =
      await serviceSupabase.rpc("prepare_menu_image_upload", {
        p_room_id: roomId,
        p_host_user_id: hostUserId,
        p_image_id: imageId,
      });

    if (reservationError || reservedPath !== storagePath) {
      if (reservationError?.code === "42501") {
        return errorResponse("room_not_found", 404);
      }
      if (reservationError?.message.includes("room_image_limit")) {
        return errorResponse("room_image_limit", 409);
      }
      safeLogger.error("menu_image_reservation_failed", {
        roomId,
        errorCode: reservationDiagnosticCode(reservationError?.code),
        status: "failed",
      });
      return errorResponse("upload_reservation_failed", 500);
    }

    const { data: signedUpload, error: signingError } =
      await serviceSupabase.storage
        .from("menu-images")
        .createSignedUploadUrl(storagePath, { upsert: false });

    if (signingError || !signedUpload?.token) {
      const cleanup = await abortPreparedUpload(
        serviceSupabase,
        roomId,
        hostUserId,
        imageId,
      );
      if (cleanup.error) {
        safeLogger.error("menu_image_cleanup_failed", {
          roomId,
          errorCode: "upload_cleanup_failed",
          status: "failed",
        });
        return errorResponse("upload_cleanup_failed", 500);
      }
      return errorResponse("upload_signing_failed", 500);
    }

    return NextResponse.json({
      imageId,
      signedUpload: { path: storagePath, token: signedUpload.token },
    });
  }

  if (action === "confirm") {
    const identity = confirmIdentitySchema.safeParse(rawBody);
    if (!identity.success) {
      return errorResponse("invalid_normalized_image", 400);
    }
    const hostUserId = await verifiedHostId(userSupabase, roomId);
    if (!hostUserId) {
      return errorResponse("room_not_found", 404);
    }

    const serviceSupabase = createServiceRoleSupabaseClient();
    const expectedPath = `${roomId}/${identity.data.imageId}`;
    const parsed = confirmSchema.safeParse(rawBody);
    if (!parsed.success) {
      const cleanup = await abortPreparedUpload(
        serviceSupabase,
        roomId,
        hostUserId,
        identity.data.imageId,
      );
      if (cleanup.error) {
        return errorResponse("upload_cleanup_failed", 500);
      }
      return errorResponse("invalid_normalized_image", 400);
    }

    const { data: uploadedObject, error: downloadError } =
      await serviceSupabase.storage.from("menu-images").download(expectedPath);
    if (downloadError || !uploadedObject) {
      const cleanup = await abortPreparedUpload(
        serviceSupabase,
        roomId,
        hostUserId,
        parsed.data.imageId,
      );
      if (cleanup.error) {
        return errorResponse("upload_cleanup_failed", 500);
      }
      return errorResponse("uploaded_object_missing", 400);
    }
    if (
      uploadedObject.type !== "image/webp" ||
      uploadedObject.size <= 0 ||
      uploadedObject.size > MAX_NORMALIZED_BYTES ||
      uploadedObject.size !== parsed.data.byteSize
    ) {
      const cleanup = await abortPreparedUpload(
        serviceSupabase,
        roomId,
        hostUserId,
        parsed.data.imageId,
      );
      if (cleanup.error) {
        return errorResponse("upload_cleanup_failed", 500);
      }
      return errorResponse("invalid_uploaded_object", 400);
    }

    const { data, error } = await serviceSupabase.rpc(
      "create_menu_image_upload",
      {
        p_room_id: roomId,
        p_host_user_id: hostUserId,
        p_image_id: parsed.data.imageId,
        p_mime_type: uploadedObject.type,
        p_byte_size: uploadedObject.size,
        p_width: parsed.data.width,
        p_height: parsed.data.height,
      },
    );

    if (error) {
      if (error.code === "42501") {
        return errorResponse("room_not_found", 404);
      }
      const cleanup = await abortPreparedUpload(
        serviceSupabase,
        roomId,
        hostUserId,
        parsed.data.imageId,
      );
      if (cleanup.error) {
        return errorResponse("upload_cleanup_failed", 500);
      }
      if (error.message.includes("room_image_limit")) {
        return errorResponse("room_image_limit", 409);
      }
      if (error.message.includes("image_confirmation_conflict")) {
        return errorResponse("image_confirmation_conflict", 409);
      }
      if (error.message.includes("upload_reservation_aborted")) {
        return errorResponse("upload_reservation_aborted", 409);
      }
      if (error.message.includes("upload_reservation_expired")) {
        return errorResponse("upload_reservation_expired", 409);
      }
      return errorResponse("image_confirmation_failed", 500);
    }

    const row = (data as AtomicUploadRow[] | null)?.[0];
    if (!row) {
      const cleanup = await abortPreparedUpload(
        serviceSupabase,
        roomId,
        hostUserId,
        parsed.data.imageId,
      );
      if (cleanup.error) {
        return errorResponse("upload_cleanup_failed", 500);
      }
      return errorResponse("image_confirmation_failed", 500);
    }

    await enqueueRecognition(row.job_id).catch(() => undefined);

    return NextResponse.json(
      {
        imageId: row.image_id,
        jobId: row.job_id,
        position: row.position,
        status: row.status,
      },
      { status: 201 },
    );
  }

  if (action === "abort") {
    const parsed = abortSchema.safeParse(rawBody);
    if (!parsed.success) {
      return errorResponse("invalid_upload_action", 400);
    }
    const hostUserId = await verifiedHostId(userSupabase, roomId);
    if (!hostUserId) {
      return errorResponse("room_not_found", 404);
    }

    const serviceSupabase = createServiceRoleSupabaseClient();
    const cleanup = await abortPreparedUpload(
      serviceSupabase,
      roomId,
      hostUserId,
      parsed.data.imageId,
    );
    if (cleanup.error) {
      if ("code" in cleanup.error && cleanup.error.code === "42501") {
        return errorResponse("room_not_found", 404);
      }
      return errorResponse("upload_cleanup_failed", 500);
    }
    return NextResponse.json({ aborted: cleanup.aborted });
  }

  return errorResponse("invalid_upload_action", 400);
}
