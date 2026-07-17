import { describe, expect, it, vi } from "vitest";
import {
  ImageNormalizationError,
  createImageNormalizer,
  type ImageNormalizationPlatform,
} from "./normalize-image";

const VALID_PNG_BYTES = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00,
  0x0d, 0x49, 0x48, 0x44, 0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00,
  0x00, 0x01, 0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4, 0x89,
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x44, 0x41, 0x54, 0x08, 0xd7, 0x63,
  0xf8, 0xcf, 0xc0, 0xf0, 0x1f, 0x00, 0x05, 0x00, 0x01, 0xff, 0x89,
  0x99, 0x3d, 0x1d, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44,
  0xae, 0x42, 0x60, 0x82,
]);

function platform(overrides: Partial<ImageNormalizationPlatform> = {}) {
  const output = new Blob([new Uint8Array(256)], { type: "image/webp" });
  const base: ImageNormalizationPlatform = {
    convertHeic: vi.fn(async () =>
      new Blob([VALID_PNG_BYTES], { type: "image/png" }),
    ),
    decode: vi.fn(async () => ({
      source: {} as CanvasImageSource,
      width: 4000,
      height: 2000,
      close: vi.fn(),
    })),
    createCanvas: vi.fn(() => ({
      draw: vi.fn(),
      encodeWebp: vi.fn(async () => output),
    })),
  };

  return { ...base, ...overrides };
}

describe("normalizeImage", () => {
  it("normalizes a valid raster Blob to an oriented, scaled WebP", async () => {
    const browser = platform();
    const normalizeImage = createImageNormalizer(browser);
    const file = new File([VALID_PNG_BYTES], "menu.png", {
      type: "image/png",
    });

    const result = await normalizeImage(file);

    expect(browser.decode).toHaveBeenCalledWith(file);
    expect(browser.createCanvas).toHaveBeenCalledWith(3000, 1500);
    expect(result).toMatchObject({
      width: 3000,
      height: 1500,
      mimeType: "image/webp",
    });
    expect(result.blob.type).toBe("image/webp");
  });

  it("passes HEIC through the conversion adapter before canvas decoding", async () => {
    const converted = new Blob([VALID_PNG_BYTES], { type: "image/png" });
    const browser = platform({
      convertHeic: vi.fn(async () => converted),
    });
    const normalizeImage = createImageNormalizer(browser);
    const heic = new File([new Uint8Array([0, 0, 0, 24])], "menu.heic", {
      type: "image/heic",
    });

    await expect(normalizeImage(heic)).resolves.toMatchObject({
      mimeType: "image/webp",
    });
    expect(browser.convertHeic).toHaveBeenCalledWith(heic);
    expect(browser.decode).toHaveBeenCalledWith(converted);
  });

  it("decreases WebP quality until the normalized byte limit is met", async () => {
    const encodeWebp = vi
      .fn()
      .mockResolvedValueOnce(
        new Blob([new Uint8Array(4_000_001)], { type: "image/webp" }),
      )
      .mockResolvedValueOnce(
        new Blob([new Uint8Array(3_000_000)], { type: "image/webp" }),
      );
    const browser = platform({
      createCanvas: vi.fn(() => ({ draw: vi.fn(), encodeWebp })),
    });

    const result = await createImageNormalizer(browser)(
      new File([VALID_PNG_BYTES], "menu.png", { type: "image/png" }),
    );

    expect(result.blob.size).toBe(3_000_000);
    expect(encodeWebp).toHaveBeenNthCalledWith(1, 0.9);
    expect(encodeWebp).toHaveBeenNthCalledWith(2, 0.82);
  });

  it("returns a typed invalid_image error for corrupt bytes", async () => {
    const browser = platform({
      decode: vi.fn().mockRejectedValue(new DOMException("decode failed")),
    });

    await expect(
      createImageNormalizer(browser)(
        new File([new Uint8Array([1, 2, 3])], "broken.jpg", {
          type: "image/jpeg",
        }),
      ),
    ).rejects.toMatchObject({
      code: "invalid_image",
    } satisfies Partial<ImageNormalizationError>);
  });
});
