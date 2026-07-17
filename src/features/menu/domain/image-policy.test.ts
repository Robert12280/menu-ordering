import { describe, expect, it } from "vitest";
import {
  ImagePolicyError,
  MAX_IMAGES_PER_ROOM,
  MAX_SOURCE_BYTES,
  SUPPORTED_IMAGE_TYPES,
  validateRoomImageCount,
  validateSourceImage,
} from "./image-policy";

describe("validateSourceImage", () => {
  it.each([
    "image/jpeg",
    "image/png",
    "image/webp",
    "image/heic",
    "image/heif",
  ])("accepts the supported MIME type %s", (type) => {
    expect(SUPPORTED_IMAGE_TYPES).toContain(type);
    expect(() => validateSourceImage({ type, size: 1 })).not.toThrow();
  });

  it("rejects an unsupported MIME type with a typed error", () => {
    expect.assertions(2);

    try {
      validateSourceImage({ type: "image/gif", size: 1 });
    } catch (error) {
      expect(error).toBeInstanceOf(ImagePolicyError);
      expect((error as ImagePolicyError).code).toBe("unsupported_type");
    }
  });

  it("accepts a source image exactly at the 20 MB byte limit", () => {
    expect(MAX_SOURCE_BYTES).toBe(20_000_000);
    expect(() =>
      validateSourceImage({ type: "image/jpeg", size: 20_000_000 }),
    ).not.toThrow();
  });

  it("rejects a source image one byte over the 20 MB byte limit", () => {
    expect.assertions(2);

    try {
      validateSourceImage({ type: "image/jpeg", size: 20_000_001 });
    } catch (error) {
      expect(error).toBeInstanceOf(ImagePolicyError);
      expect((error as ImagePolicyError).code).toBe("source_too_large");
    }
  });
});

describe("validateRoomImageCount", () => {
  it("accepts seven existing images before adding another", () => {
    expect(MAX_IMAGES_PER_ROOM).toBe(8);
    expect(() => validateRoomImageCount(7)).not.toThrow();
  });

  it("rejects adding an image when the room already has eight", () => {
    expect.assertions(2);

    try {
      validateRoomImageCount(8);
    } catch (error) {
      expect(error).toBeInstanceOf(ImagePolicyError);
      expect((error as ImagePolicyError).code).toBe("room_image_limit");
    }
  });
});
