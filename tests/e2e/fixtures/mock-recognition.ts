import type { Page } from "@playwright/test";

interface FilePayload {
  name: string;
  mimeType: string;
  buffer: Buffer;
}

const PNG_SIGNATURE = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
]);

export async function mockMenuImages(page: Page): Promise<FilePayload[]> {
  const byteArrays = await page.evaluate(async () => {
    const colors = ["#ef4444", "#3b82f6"];

    return Promise.all(
      colors.map(async (color) => {
        const canvas = document.createElement("canvas");
        canvas.width = 32;
        canvas.height = 32;

        const context = canvas.getContext("2d");
        if (!context) {
          throw new Error("Canvas 2D context is unavailable");
        }

        context.fillStyle = color;
        context.fillRect(0, 0, canvas.width, canvas.height);

        const blob = await new Promise<Blob>((resolve, reject) => {
          canvas.toBlob((result) => {
            if (result) {
              resolve(result);
            } else {
              reject(new Error("Chromium could not encode the fixture PNG"));
            }
          }, "image/png");
        });

        return Array.from(new Uint8Array(await blob.arrayBuffer()));
      }),
    );
  });

  return byteArrays.map((bytes, index) => {
    const buffer = Buffer.from(bytes);
    if (
      buffer.length <= PNG_SIGNATURE.length ||
      !buffer.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE)
    ) {
      throw new Error(`Browser fixture ${index + 1} is not a valid PNG payload`);
    }

    return {
      name: `menu-page-${index + 1}.png`,
      mimeType: "image/png",
      buffer,
    };
  });
}
