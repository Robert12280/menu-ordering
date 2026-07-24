import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  createServiceRoleSupabaseClient,
  createUserScopedSupabaseClient,
  enqueueRecognition,
} =
  vi.hoisted(() => ({
    createServiceRoleSupabaseClient: vi.fn(),
    createUserScopedSupabaseClient: vi.fn(),
    enqueueRecognition: vi.fn(),
  }));
const { safeLogger } = vi.hoisted(() => ({
  safeLogger: {
    info: vi.fn(),
    error: vi.fn(),
  },
}));

vi.mock("@/lib/supabase/server", () => ({
  createServiceRoleSupabaseClient,
  createUserScopedSupabaseClient,
}));
vi.mock("@/features/menu/server/jobs", () => ({ enqueueRecognition }));
vi.mock("@/lib/observability/safe-logger", () => ({ safeLogger }));

import { POST } from "./route";

const ROOM_ID = "10000000-0000-4000-8000-000000000001";
const IMAGE_ID = "20000000-0000-4000-8000-000000000002";
const JOB_ID = "30000000-0000-4000-8000-000000000003";
const HOST_ID = "40000000-0000-4000-8000-000000000004";

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

function request(body: unknown) {
  return new Request(`http://localhost/api/rooms/${ROOM_ID}/images`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      host: "localhost",
      origin: "http://localhost",
    },
    body: JSON.stringify(body),
  });
}

function context() {
  return { params: Promise.resolve({ roomId: ROOM_ID }) };
}

const normalizedMetadata = {
  mimeType: "image/webp",
  byteSize: 750_000,
  width: 1500,
  height: 1000,
};

const prepareBody = {
  action: "prepare",
  sourceMimeType: "image/jpeg",
  sourceByteSize: 1_000_000,
  ...normalizedMetadata,
};

const confirmBody = {
  action: "confirm",
  imageId: IMAGE_ID,
  ...normalizedMetadata,
};

describe("POST /api/rooms/:roomId/images", () => {
  const createSignedUploadUrl = vi.fn();
  const download = vi.fn();
  const remove = vi.fn();
  const from = vi.fn();
  const roomMaybeSingle = vi.fn();
  const getUser = vi.fn();
  const serviceRpc = vi.fn();
  const userRpc = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(globalThis.crypto, "randomUUID").mockReturnValue(IMAGE_ID);
    createServiceRoleSupabaseClient.mockReturnValue({
      storage: {
        from: vi.fn(() => ({ createSignedUploadUrl, download, remove })),
      },
      rpc: serviceRpc,
    });
    roomMaybeSingle.mockResolvedValue({
      data: { id: ROOM_ID },
      error: null,
    });
    from.mockImplementation((table: string) => {
      if (table === "rooms") {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              maybeSingle: roomMaybeSingle,
            })),
          })),
        };
      }
      return {
        select: vi.fn(() => ({
          eq: vi.fn().mockResolvedValue({ count: 7, error: null }),
        })),
      };
    });
    getUser.mockResolvedValue({
      data: { user: { id: HOST_ID } },
      error: null,
    });
    createUserScopedSupabaseClient.mockResolvedValue({
      auth: {
        getUser,
      },
      from,
      rpc: userRpc,
    });
    createSignedUploadUrl.mockResolvedValue({
      data: {
        path: `${ROOM_ID}/${IMAGE_ID}`,
        token: "signed-upload-token",
        signedUrl: "http://storage.local/signed-upload",
      },
      error: null,
    });
    remove.mockResolvedValue({ data: [], error: null });
    download.mockResolvedValue({
      data: new Blob([new Uint8Array(750_000)], { type: "image/webp" }),
      error: null,
    });
    enqueueRecognition.mockResolvedValue(undefined);
    serviceRpc.mockImplementation((functionName: string) => {
      if (functionName === "prepare_menu_image_upload") {
        return Promise.resolve({
          data: `${ROOM_ID}/${IMAGE_ID}`,
          error: null,
        });
      }
      if (functionName === "abort_menu_image_upload") {
        return Promise.resolve({ data: true, error: null });
      }
      return Promise.resolve({
        data: [
          {
            image_id: IMAGE_ID,
            job_id: JOB_ID,
            position: 0,
            status: "queued",
          },
        ],
        error: null,
      });
    });
  });

  it("prepares a canonical signed path without creating an image or job", async () => {
    const response = await POST(request(prepareBody), context());

    expect(response.status).toBe(200);
    expect(createSignedUploadUrl).toHaveBeenCalledWith(
      `${ROOM_ID}/${IMAGE_ID}`,
      { upsert: false },
    );
    expect(from).toHaveBeenCalledWith("rooms");
    expect(from).toHaveBeenCalledWith("menu_images");
    expect(serviceRpc).toHaveBeenCalledWith("prepare_menu_image_upload", {
      p_host_user_id: HOST_ID,
      p_image_id: IMAGE_ID,
      p_room_id: ROOM_ID,
    });
    expect(userRpc).not.toHaveBeenCalled();
    await expect(response.json()).resolves.toEqual({
      imageId: IMAGE_ID,
      signedUpload: {
        path: `${ROOM_ID}/${IMAGE_ID}`,
        token: "signed-upload-token",
      },
    });
  });

  it("logs only a fixed PostgREST category when upload reservation fails", async () => {
    serviceRpc.mockResolvedValue({
      data: null,
      error: {
        code: "PGRST202",
        message: `schema cache leaked ${ROOM_ID} and secret-key`,
        details: "sensitive database details",
      },
    });

    const response = await POST(request(prepareBody), context());

    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toEqual({
      error: { code: "upload_reservation_failed" },
    });
    expect(safeLogger.error).toHaveBeenCalledWith(
      "menu_image_reservation_failed",
      {
        roomId: ROOM_ID,
        errorCode: "postgrest_schema_cache",
        status: "failed",
      },
    );
    expect(JSON.stringify(safeLogger.error.mock.calls)).not.toContain(
      "secret-key",
    );
    expect(JSON.stringify(safeLogger.error.mock.calls)).not.toContain(
      "sensitive database details",
    );
  });

  it("rejects an oversized declared body before reading or authenticating", async () => {
    const candidate = request(prepareBody);
    candidate.headers.set("content-length", "4097");
    const readBody = vi.spyOn(candidate.body!, "getReader");

    const response = await POST(candidate, context());

    expect(response.status).toBe(413);
    await expect(response.json()).resolves.toEqual({
      error: { code: "payload_too_large" },
    });
    expect(readBody).not.toHaveBeenCalled();
    expect(createUserScopedSupabaseClient).not.toHaveBeenCalled();
    expect(createServiceRoleSupabaseClient).not.toHaveBeenCalled();
  });

  it("rejects an oversized streaming body without a Content-Length", async () => {
    const candidate = new Request(
      `http://localhost/api/rooms/${ROOM_ID}/images`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          host: "localhost",
          origin: "http://localhost",
        },
        body: JSON.stringify({ padding: "x".repeat(4096) }),
      },
    );

    const response = await POST(candidate, context());

    expect(response.status).toBe(413);
    await expect(response.json()).resolves.toEqual({
      error: { code: "payload_too_large" },
    });
    expect(createUserScopedSupabaseClient).not.toHaveBeenCalled();
    expect(createServiceRoleSupabaseClient).not.toHaveBeenCalled();
  });

  it("confirms the uploaded object by atomically creating the image and job", async () => {
    const response = await POST(request(confirmBody), context());

    expect(response.status).toBe(201);
    expect(createSignedUploadUrl).not.toHaveBeenCalled();
    expect(download).toHaveBeenCalledWith(`${ROOM_ID}/${IMAGE_ID}`);
    expect(serviceRpc).toHaveBeenCalledWith("create_menu_image_upload", {
      p_byte_size: 750_000,
      p_height: 1000,
      p_host_user_id: HOST_ID,
      p_image_id: IMAGE_ID,
      p_mime_type: "image/webp",
      p_room_id: ROOM_ID,
      p_width: 1500,
    });
    expect(userRpc).not.toHaveBeenCalled();
    expect(enqueueRecognition).toHaveBeenCalledWith(JOB_ID);
    expect(serviceRpc.mock.invocationCallOrder[0]).toBeLessThan(
      enqueueRecognition.mock.invocationCallOrder[0],
    );
    await expect(response.json()).resolves.toEqual({
      imageId: IMAGE_ID,
      jobId: JOB_ID,
      position: 0,
      status: "queued",
    });
  });

  it.each([
    ["resolve", null],
    ["reject", new Error("worker unavailable")],
    ["timeout", new DOMException("worker timed out", "TimeoutError")],
  ] as const)(
    "waits for the post-commit wake to %s before returning 201",
    async (_settlement, wakeError) => {
      const commit = deferred<{
        data: Array<{
          image_id: string;
          job_id: string;
          position: number;
          status: "queued";
        }>;
        error: null;
      }>();
      const wake = deferred<void>();
      serviceRpc.mockImplementation((functionName: string) => {
        if (functionName === "create_menu_image_upload") {
          return commit.promise;
        }
        return Promise.resolve({ data: true, error: null });
      });
      enqueueRecognition.mockReturnValue(wake.promise);

      let responseSettled = false;
      const responsePromise = POST(request(confirmBody), context()).then(
        (response) => {
          responseSettled = true;
          return response;
        },
      );

      await vi.waitFor(() =>
        expect(serviceRpc).toHaveBeenCalledWith(
          "create_menu_image_upload",
          expect.anything(),
        ),
      );
      expect(enqueueRecognition).not.toHaveBeenCalled();

      commit.resolve({
        data: [
          {
            image_id: IMAGE_ID,
            job_id: JOB_ID,
            position: 0,
            status: "queued",
          },
        ],
        error: null,
      });
      await vi.waitFor(() =>
        expect(enqueueRecognition).toHaveBeenCalledWith(JOB_ID),
      );
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(responseSettled).toBe(false);

      if (wakeError) {
        wake.reject(wakeError);
      } else {
        wake.resolve();
      }

      const response = await responsePromise;
      expect(response.status).toBe(201);
      expect(remove).not.toHaveBeenCalled();
    },
  );

  it("keeps a committed confirmation successful when the best-effort wake fails", async () => {
    enqueueRecognition.mockRejectedValue(new Error("worker unavailable"));

    const response = await POST(request(confirmBody), context());

    expect(response.status).toBe(201);
    expect(enqueueRecognition).toHaveBeenCalledWith(JOB_ID);
  });

  it.each([
    [{ ...prepareBody, sourceMimeType: "image/gif" }, "unsupported_type"],
    [{ ...prepareBody, sourceByteSize: 20_000_001 }, "source_too_large"],
    [{ ...prepareBody, mimeType: "image/jpeg" }, "invalid_normalized_image"],
    [{ ...prepareBody, byteSize: 4_000_001 }, "invalid_normalized_image"],
    [{ ...prepareBody, width: 3001 }, "invalid_normalized_image"],
  ])("rejects invalid image metadata before signing", async (body, code) => {
    const response = await POST(request(body), context());

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({ error: { code } });
    expect(createServiceRoleSupabaseClient).not.toHaveBeenCalled();
    expect(serviceRpc).not.toHaveBeenCalled();
    expect(userRpc).not.toHaveBeenCalled();
  });

  it("maps the atomic room image limit to conflict", async () => {
    serviceRpc.mockImplementation((functionName: string) => {
      if (functionName === "abort_menu_image_upload") {
        return Promise.resolve({ data: true, error: null });
      }
      return Promise.resolve({
        data: null,
        error: { code: "P0001", message: "room_image_limit" },
      });
    });

    const response = await POST(request(confirmBody), context());

    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toEqual({
      error: { code: "room_image_limit" },
    });
    expect(remove).toHaveBeenCalledWith([`${ROOM_ID}/${IMAGE_ID}`]);
  });

  it("cleans an unreferenced canonical object for a strict-payload violation", async () => {
    const response = await POST(
      request({ ...confirmBody, storagePath: `${ROOM_ID}/another-image` }),
      context(),
    );

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: { code: "invalid_normalized_image" },
    });
    expect(download).not.toHaveBeenCalled();
    expect(serviceRpc).toHaveBeenCalledWith("abort_menu_image_upload", {
      p_host_user_id: HOST_ID,
      p_image_id: IMAGE_ID,
      p_room_id: ROOM_ID,
    });
    expect(remove).toHaveBeenCalledWith([`${ROOM_ID}/${IMAGE_ID}`]);
    expect(serviceRpc).not.toHaveBeenCalledWith(
      "create_menu_image_upload",
      expect.anything(),
    );
  });

  it("cleans an unreferenced canonical object for invalid normalized metadata", async () => {
    const response = await POST(
      request({ ...confirmBody, width: 0 }),
      context(),
    );

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: { code: "invalid_normalized_image" },
    });
    expect(remove).toHaveBeenCalledWith([`${ROOM_ID}/${IMAGE_ID}`]);
    expect(download).not.toHaveBeenCalled();
    expect(serviceRpc).toHaveBeenCalledWith("abort_menu_image_upload", {
      p_host_user_id: HOST_ID,
      p_image_id: IMAGE_ID,
      p_room_id: ROOM_ID,
    });
    expect(serviceRpc).not.toHaveBeenCalledWith(
      "create_menu_image_upload",
      expect.anything(),
    );
  });

  it("does not delete a referenced object for a strict-payload violation", async () => {
    serviceRpc.mockImplementation((functionName: string) => {
      if (functionName === "abort_menu_image_upload") {
        return Promise.resolve({ data: false, error: null });
      }
      return Promise.resolve({ data: null, error: null });
    });

    const response = await POST(
      request({ ...confirmBody, storagePath: `${ROOM_ID}/another-image` }),
      context(),
    );

    expect(response.status).toBe(400);
    expect(remove).not.toHaveBeenCalled();
    expect(serviceRpc).toHaveBeenCalledWith("abort_menu_image_upload", {
      p_host_user_id: HOST_ID,
      p_image_id: IMAGE_ID,
      p_room_id: ROOM_ID,
    });
  });

  it("does not clean an object when the requester does not own the room", async () => {
    roomMaybeSingle.mockResolvedValue({ data: null, error: null });

    const response = await POST(
      request({ ...confirmBody, storagePath: `${ROOM_ID}/another-image` }),
      context(),
    );

    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toEqual({
      error: { code: "room_not_found" },
    });
    expect(createServiceRoleSupabaseClient).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
  });

  it("rejects confirmation when the canonical object does not exist", async () => {
    download.mockResolvedValue({
      data: null,
      error: { message: "Object not found" },
    });

    const response = await POST(request(confirmBody), context());

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: { code: "uploaded_object_missing" },
    });
    expect(serviceRpc).toHaveBeenCalledWith("abort_menu_image_upload", {
      p_host_user_id: HOST_ID,
      p_image_id: IMAGE_ID,
      p_room_id: ROOM_ID,
    });
    expect(remove).toHaveBeenCalledWith([`${ROOM_ID}/${IMAGE_ID}`]);
  });

  it.each([
    [
      "actual MIME",
      new Blob([new Uint8Array(750_000)], { type: "image/jpeg" }),
    ],
    [
      "actual bytes",
      new Blob([new Uint8Array(4_000_001)], { type: "image/webp" }),
    ],
    [
      "claimed bytes",
      new Blob([new Uint8Array(749_999)], { type: "image/webp" }),
    ],
  ])("rejects a mismatch in %s", async (_label, object) => {
    download.mockResolvedValue({ data: object, error: null });

    const response = await POST(request(confirmBody), context());

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: { code: "invalid_uploaded_object" },
    });
    expect(remove).toHaveBeenCalledWith([`${ROOM_ID}/${IMAGE_ID}`]);
    expect(serviceRpc).toHaveBeenCalledWith("abort_menu_image_upload", {
      p_host_user_id: HOST_ID,
      p_image_id: IMAGE_ID,
      p_room_id: ROOM_ID,
    });
    expect(serviceRpc).not.toHaveBeenCalledWith(
      "create_menu_image_upload",
      expect.anything(),
    );
  });

  it("does not reveal a room owned by another user", async () => {
    serviceRpc.mockImplementation((functionName: string) => {
      if (functionName === "create_menu_image_upload") {
        return Promise.resolve({
          data: null,
          error: { code: "42501", message: "room not found or not owned" },
        });
      }
      return Promise.resolve({ data: false, error: null });
    });

    const response = await POST(request(confirmBody), context());

    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toEqual({
      error: { code: "room_not_found" },
    });
    expect(remove).not.toHaveBeenCalled();
  });

  it("maps an idempotency conflict without deleting a referenced object", async () => {
    serviceRpc.mockImplementation((functionName: string) => {
      if (functionName === "abort_menu_image_upload") {
        return Promise.resolve({ data: false, error: null });
      }
      return Promise.resolve({
        data: null,
        error: { code: "P0001", message: "image_confirmation_conflict" },
      });
    });

    const response = await POST(request(confirmBody), context());

    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toEqual({
      error: { code: "image_confirmation_conflict" },
    });
    expect(serviceRpc).toHaveBeenCalledWith("abort_menu_image_upload", {
      p_host_user_id: HOST_ID,
      p_image_id: IMAGE_ID,
      p_room_id: ROOM_ID,
    });
    expect(remove).not.toHaveBeenCalled();
  });

  it("aborts a prepared upload and removes its canonical object", async () => {
    const response = await POST(
      request({ action: "abort", imageId: IMAGE_ID }),
      context(),
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ aborted: true });
    expect(serviceRpc).toHaveBeenCalledWith("abort_menu_image_upload", {
      p_host_user_id: HOST_ID,
      p_image_id: IMAGE_ID,
      p_room_id: ROOM_ID,
    });
    expect(remove).toHaveBeenCalledWith([`${ROOM_ID}/${IMAGE_ID}`]);
  });

  it("does not remove an object when abort reports a confirmed reservation", async () => {
    serviceRpc.mockResolvedValue({ data: false, error: null });

    const response = await POST(
      request({ action: "abort", imageId: IMAGE_ID }),
      context(),
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ aborted: false });
    expect(remove).not.toHaveBeenCalled();
  });

  it("retries Storage cleanup on a second abort after the first remove fails", async () => {
    serviceRpc.mockResolvedValue({ data: true, error: null });
    remove
      .mockResolvedValueOnce({
        data: null,
        error: {
          name: "StorageApiError",
          message: "Storage unavailable",
          status: 503,
          statusCode: "service_unavailable",
        },
      })
      .mockResolvedValueOnce({ data: [], error: null });

    const firstResponse = await POST(
      request({ action: "abort", imageId: IMAGE_ID }),
      context(),
    );
    const retryResponse = await POST(
      request({ action: "abort", imageId: IMAGE_ID }),
      context(),
    );

    expect(firstResponse.status).toBe(500);
    expect(retryResponse.status).toBe(200);
    await expect(retryResponse.json()).resolves.toEqual({ aborted: true });
    expect(remove).toHaveBeenCalledTimes(2);
  });

  it("logs only stable upload cleanup metadata when abort cleanup fails", async () => {
    createSignedUploadUrl.mockResolvedValue({
      data: null,
      error: { message: "signed URL failed" },
    });
    remove.mockResolvedValue({
      data: null,
      error: {
        message: `storage cleanup leaked ${ROOM_ID}/${IMAGE_ID}`,
        status: 500,
        statusCode: "boom",
      },
    });

    const response = await POST(request(prepareBody), context());

    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toEqual({
      error: { code: "upload_cleanup_failed" },
    });
    expect(safeLogger.error).toHaveBeenCalledWith("menu_image_cleanup_failed", {
      roomId: ROOM_ID,
      errorCode: "upload_cleanup_failed",
      status: "failed",
    });
  });

  it("treats removal of an already-missing object as successful cleanup", async () => {
    remove.mockResolvedValue({
      data: null,
      error: {
        name: "StorageApiError",
        message: "Object not found",
        status: 404,
        statusCode: "not_found",
      },
    });

    const response = await POST(
      request({ action: "abort", imageId: IMAGE_ID }),
      context(),
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ aborted: true });
    expect(remove).toHaveBeenCalledWith([`${ROOM_ID}/${IMAGE_ID}`]);
  });
});
