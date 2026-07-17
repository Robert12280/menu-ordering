import { beforeEach, describe, expect, it, vi } from "vitest";

const { processRecognitionJob, readServerEnv } = vi.hoisted(() => ({
  processRecognitionJob: vi.fn(),
  readServerEnv: vi.fn(),
}));

vi.mock("@/features/menu/server/jobs", () => ({ processRecognitionJob }));
vi.mock("@/lib/env/server", () => ({ readServerEnv }));

import { POST } from "./route";

const JOB_ID = "10000000-0000-4000-8000-000000000001";

function request(secret = "worker-secret") {
  return new Request(`http://localhost/api/internal/recognition-jobs/${JOB_ID}`, {
    method: "POST",
    headers: { "x-recognition-worker-secret": secret },
  });
}

function context(jobId = JOB_ID) {
  return { params: Promise.resolve({ jobId }) };
}

describe("POST /api/internal/recognition-jobs/:jobId", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    readServerEnv.mockReturnValue({
      RECOGNITION_WORKER_SECRET: "worker-secret",
    });
    processRecognitionJob.mockResolvedValue({ outcome: "completed" });
  });

  it("rejects an invalid worker secret without processing the job", async () => {
    const response = await POST(request("wrong-secret"), context());

    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toEqual({
      error: { code: "unauthorized" },
    });
    expect(processRecognitionJob).not.toHaveBeenCalled();
  });

  it("returns a fixed failure when worker configuration is unavailable", async () => {
    readServerEnv.mockImplementation(() => {
      throw new Error("RECOGNITION_WORKER_SECRET is missing");
    });

    const response = await POST(request(), context());

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toEqual({ outcome: "retryable" });
    expect(processRecognitionJob).not.toHaveBeenCalled();
  });

  it("returns only the safe processing outcome", async () => {
    const response = await POST(request(), context());

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ outcome: "completed" });
    expect(processRecognitionJob).toHaveBeenCalledWith(JOB_ID);
  });

  it("rejects a malformed job id without touching the worker", async () => {
    const response = await POST(request(), context("not-a-uuid"));

    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toEqual({
      error: { code: "job_not_found" },
    });
    expect(processRecognitionJob).not.toHaveBeenCalled();
  });

  it("maps processing transport errors to a fixed retryable response", async () => {
    processRecognitionJob.mockRejectedValue(
      new Error("private image URL and provider details must not leak"),
    );

    const response = await POST(request(), context());

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toEqual({ outcome: "retryable" });
  });
});
