export const MENU_MUTATION_MAX_BYTES = 1_048_576;
export const SMALL_MUTATION_MAX_BYTES = 4_096;

export type MutationGuardErrorCode =
  | "cross_origin_request"
  | "unsupported_media_type"
  | "payload_too_large";

export class MutationGuardError extends Error {
  constructor(
    public readonly code: MutationGuardErrorCode,
    public readonly status: 403 | 413 | 415,
  ) {
    super(code);
    this.name = "MutationGuardError";
  }
}

export function assertMutationMetadata(request: Request, maxBytes: number) {
  const requestOrigin = new URL(request.url).origin;
  if (request.headers.get("origin") !== requestOrigin) {
    throw new MutationGuardError("cross_origin_request", 403);
  }
  if (request.headers.get("content-type")?.toLowerCase() !== "application/json") {
    throw new MutationGuardError("unsupported_media_type", 415);
  }

  const declaredLength = request.headers.get("content-length");
  if (declaredLength !== null) {
    const parsedLength = Number(declaredLength);
    if (
      !Number.isSafeInteger(parsedLength) ||
      parsedLength < 0 ||
      parsedLength > maxBytes
    ) {
      throw new MutationGuardError("payload_too_large", 413);
    }
  }
}

export async function readLimitedJson(
  request: Request,
  maxBytes: number,
): Promise<unknown> {
  const reader = request.body?.getReader();
  if (!reader) return null;

  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel().catch(() => undefined);
        throw new MutationGuardError("payload_too_large", 413);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const bytes = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }

  try {
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    return null;
  }
}

export function mutationGuardResponse(error: MutationGuardError) {
  return Response.json({ error: { code: error.code } }, { status: error.status });
}
