export const SUPPORTED_IMAGE_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/heic",
  "image/heif",
] as const;

export const MAX_SOURCE_BYTES = 20_000_000;
export const MAX_NORMALIZED_BYTES = 4_000_000;
export const MAX_LONG_EDGE = 3000;
export const MAX_IMAGES_PER_ROOM = 8;

export type ImagePolicyErrorCode =
  | "unsupported_type"
  | "source_too_large"
  | "room_image_limit";

export class ImagePolicyError extends Error {
  readonly code: ImagePolicyErrorCode;

  constructor(code: ImagePolicyErrorCode, message: string) {
    super(message);
    this.name = "ImagePolicyError";
    this.code = code;
  }
}

export function validateSourceImage(
  file: Pick<File, "type" | "size">,
): void {
  if (!SUPPORTED_IMAGE_TYPES.some((type) => type === file.type)) {
    throw new ImagePolicyError(
      "unsupported_type",
      `Unsupported image type: ${file.type}`,
    );
  }

  if (file.size > MAX_SOURCE_BYTES) {
    throw new ImagePolicyError(
      "source_too_large",
      `Source image exceeds ${MAX_SOURCE_BYTES} bytes`,
    );
  }
}

export function validateRoomImageCount(currentImageCount: number): void {
  if (currentImageCount >= MAX_IMAGES_PER_ROOM) {
    throw new ImagePolicyError(
      "room_image_limit",
      `Room already has ${MAX_IMAGES_PER_ROOM} images`,
    );
  }
}
