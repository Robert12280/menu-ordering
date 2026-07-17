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
import {
  createServiceRoleSupabaseClient,
  createUserScopedSupabaseClient,
} from "@/lib/supabase/server";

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

async function removeUploadedObject(storagePath: string) {
  const serviceSupabase = createServiceRoleSupabaseClient();
  return serviceSupabase.storage.from("menu-images").remove([storagePath]);
}

export async function POST(request: Request, context: RouteContext) {
  const { roomId } = await context.params;
  if (!z.string().uuid().safeParse(roomId).success) {
    return errorResponse("room_not_found", 404);
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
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

    if (!(await verifiedHostId(userSupabase, roomId))) {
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
    const { data: signedUpload, error: signingError } =
      await serviceSupabase.storage
        .from("menu-images")
        .createSignedUploadUrl(storagePath, { upsert: false });

    if (signingError || !signedUpload?.token) {
      return errorResponse("upload_signing_failed", 500);
    }

    return NextResponse.json({
      imageId,
      signedUpload: { path: storagePath, token: signedUpload.token },
    });
  }

  if (action === "confirm") {
    const parsed = confirmSchema.safeParse(rawBody);
    if (!parsed.success) {
      return errorResponse("invalid_normalized_image", 400);
    }
    const expectedPath = `${roomId}/${parsed.data.imageId}`;
    const hostUserId = await verifiedHostId(userSupabase, roomId);
    if (!hostUserId) {
      return errorResponse("room_not_found", 404);
    }

    const serviceSupabase = createServiceRoleSupabaseClient();
    const { data: uploadedObject, error: downloadError } =
      await serviceSupabase.storage.from("menu-images").download(expectedPath);
    if (downloadError || !uploadedObject) {
      return errorResponse("uploaded_object_missing", 400);
    }
    if (
      uploadedObject.type !== "image/webp" ||
      uploadedObject.size <= 0 ||
      uploadedObject.size > MAX_NORMALIZED_BYTES ||
      uploadedObject.size !== parsed.data.byteSize
    ) {
      const cleanup = await serviceSupabase.storage
        .from("menu-images")
        .remove([expectedPath]);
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
      const cleanup = await removeUploadedObject(expectedPath);
      if (cleanup.error) {
        return errorResponse("upload_cleanup_failed", 500);
      }
      if (error.message.includes("room_image_limit")) {
        return errorResponse("room_image_limit", 409);
      }
      return errorResponse("image_confirmation_failed", 500);
    }

    const row = (data as AtomicUploadRow[] | null)?.[0];
    if (!row) {
      const cleanup = await removeUploadedObject(expectedPath);
      if (cleanup.error) {
        return errorResponse("upload_cleanup_failed", 500);
      }
      return errorResponse("image_confirmation_failed", 500);
    }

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

  return errorResponse("invalid_upload_action", 400);
}
