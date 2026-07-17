"use client";

import {
  MAX_LONG_EDGE,
  MAX_NORMALIZED_BYTES,
  validateSourceImage,
} from "../domain/image-policy";

const WEBP_QUALITY_STEPS = [0.9, 0.82, 0.74, 0.66, 0.58, 0.5, 0.42];

export interface NormalizedImage {
  blob: Blob;
  width: number;
  height: number;
  mimeType: "image/webp";
}

export type ImageNormalizationErrorCode =
  | "invalid_image"
  | "normalized_too_large";

export class ImageNormalizationError extends Error {
  readonly code: ImageNormalizationErrorCode;

  constructor(
    code: ImageNormalizationErrorCode,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = "ImageNormalizationError";
    this.code = code;
  }
}

export interface DecodedImage {
  source: CanvasImageSource;
  width: number;
  height: number;
  close(): void;
}

export interface ImageCanvas {
  draw(source: CanvasImageSource): void;
  encodeWebp(quality: number): Promise<Blob>;
}

export interface ImageNormalizationPlatform {
  convertHeic(blob: Blob): Promise<Blob>;
  decode(blob: Blob): Promise<DecodedImage>;
  createCanvas(width: number, height: number): ImageCanvas;
}

function scaledDimensions(width: number, height: number) {
  const longEdge = Math.max(width, height);
  const scale = Math.min(1, MAX_LONG_EDGE / longEdge);

  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

function isHeic(type: string): boolean {
  return type === "image/heic" || type === "image/heif";
}

export function createImageNormalizer(platform: ImageNormalizationPlatform) {
  return async function normalizeImage(file: File): Promise<NormalizedImage> {
    validateSourceImage(file);

    try {
      const browserBlob = isHeic(file.type)
        ? await platform.convertHeic(file)
        : file;
      const decoded = await platform.decode(browserBlob);

      try {
        if (
          !Number.isFinite(decoded.width) ||
          !Number.isFinite(decoded.height) ||
          decoded.width <= 0 ||
          decoded.height <= 0
        ) {
          throw new ImageNormalizationError(
            "invalid_image",
            "Decoded image has invalid dimensions",
          );
        }

        const dimensions = scaledDimensions(decoded.width, decoded.height);
        const canvas = platform.createCanvas(
          dimensions.width,
          dimensions.height,
        );
        canvas.draw(decoded.source);

        for (const quality of WEBP_QUALITY_STEPS) {
          const blob = await canvas.encodeWebp(quality);
          if (blob.type !== "image/webp") {
            throw new ImageNormalizationError(
              "invalid_image",
              "This browser cannot encode WebP images",
            );
          }
          if (blob.size <= MAX_NORMALIZED_BYTES) {
            return { blob, ...dimensions, mimeType: "image/webp" };
          }
        }

        throw new ImageNormalizationError(
          "normalized_too_large",
          `Normalized image exceeds ${MAX_NORMALIZED_BYTES} bytes`,
        );
      } finally {
        decoded.close();
      }
    } catch (error) {
      if (error instanceof ImageNormalizationError) {
        throw error;
      }
      throw new ImageNormalizationError(
        "invalid_image",
        "Image bytes could not be decoded",
        { cause: error },
      );
    }
  };
}

const browserPlatform: ImageNormalizationPlatform = {
  async convertHeic(blob) {
    const { default: heic2any } = await import("heic2any");
    const converted = await heic2any({ blob, toType: "image/png" });
    const first = Array.isArray(converted) ? converted[0] : converted;
    if (!first) {
      throw new Error("HEIC conversion returned no image");
    }
    return first;
  },
  async decode(blob) {
    const bitmap = await createImageBitmap(blob, {
      imageOrientation: "from-image",
    });
    return {
      source: bitmap,
      width: bitmap.width,
      height: bitmap.height,
      close: () => bitmap.close(),
    };
  },
  createCanvas(width, height) {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) {
      throw new Error("Canvas 2D context is unavailable");
    }

    return {
      draw(source) {
        context.drawImage(source, 0, 0, width, height);
      },
      encodeWebp(quality) {
        return new Promise<Blob>((resolve, reject) => {
          canvas.toBlob(
            (blob) => {
              if (blob) resolve(blob);
              else reject(new Error("Canvas failed to encode WebP"));
            },
            "image/webp",
            quality,
          );
        });
      },
    };
  },
};

export const normalizeImage = createImageNormalizer(browserPlatform);
