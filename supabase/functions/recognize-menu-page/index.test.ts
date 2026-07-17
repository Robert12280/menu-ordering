import { describe, expect, it, vi } from "vitest";
import {
  handleRecognitionQueueRequest,
  type RecognitionQueueAdapter,
} from "./index";

const SECRET = "recognition-worker-secret";

function request(secret = SECRET) {
  return new Request("http://edge.test/recognize-menu-page", {
    method: "POST",
    headers: { "x-recognition-worker-secret": secret },
  });
}

function queue(
  messages: Awaited<ReturnType<RecognitionQueueAdapter["read"]>> = [],
) {
  const adapter: RecognitionQueueAdapter = {
    read: vi.fn().mockResolvedValue(messages),
    delete: vi.fn().mockResolvedValue(undefined),
  };
  return adapter;
}

describe("recognize-menu-page Edge consumer", () => {
  it("rejects an invalid worker secret before reading the queue", async () => {
    const adapter = queue();

    const response = await handleRecognitionQueueRequest(request("wrong"), {
      workerSecret: SECRET,
      internalBaseUrl: "http://next.test",
      queue: adapter,
      fetch: vi.fn(),
    });

    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toEqual({
      error: { code: "unauthorized" },
    });
    expect(adapter.read).not.toHaveBeenCalled();
  });

  it("fails closed when the worker secret is not configured", async () => {
    const adapter = queue();

    const response = await handleRecognitionQueueRequest(
      new Request("http://edge.test/recognize-menu-page", { method: "POST" }),
      {
        workerSecret: "",
        internalBaseUrl: "http://next.test",
        queue: adapter,
        fetch: vi.fn(),
      },
    );

    expect(response.status).toBe(401);
    expect(adapter.read).not.toHaveBeenCalled();
  });

  it("reads at most four messages with 330-second visibility", async () => {
    const adapter = queue();

    await handleRecognitionQueueRequest(request(), {
      workerSecret: SECRET,
      internalBaseUrl: "http://next.test",
      queue: adapter,
      fetch: vi.fn(),
    });

    expect(adapter.read).toHaveBeenCalledWith("menu-recognition", 330, 4);
  });

  it("hard-caps processing at four even if an adapter returns too many", async () => {
    const adapter = queue(
      Array.from({ length: 5 }, (_, index) => ({
        msgId: index + 1,
        message: { jobId: `job-${index + 1}` },
      })),
    );
    const fetch = vi.fn().mockResolvedValue(
      Response.json({ outcome: "retryable" }, { status: 200 }),
    );

    await handleRecognitionQueueRequest(request(), {
      workerSecret: SECRET,
      internalBaseUrl: "http://next.test",
      queue: adapter,
      fetch,
    });

    expect(fetch).toHaveBeenCalledTimes(4);
  });

  it("deletes completed, terminal failed, and skipped deliveries", async () => {
    const messages = [
      { msgId: 11, message: { jobId: "job-completed" } },
      { msgId: 12, message: { jobId: "job-failed" } },
      { msgId: 13, message: { jobId: "job-skipped" } },
    ];
    const adapter = queue(messages);
    const outcomes = ["completed", "failed", "skipped"];
    const fetch = vi.fn().mockImplementation(async () =>
      Response.json({ outcome: outcomes.shift() }, { status: 200 }),
    );

    const response = await handleRecognitionQueueRequest(request(), {
      workerSecret: SECRET,
      internalBaseUrl: "http://next.test/",
      queue: adapter,
      fetch,
    });

    expect(fetch).toHaveBeenNthCalledWith(
      1,
      "http://next.test/api/internal/recognition-jobs/job-completed",
      {
        method: "POST",
        headers: { "x-recognition-worker-secret": SECRET },
      },
    );
    expect(adapter.delete).toHaveBeenCalledTimes(3);
    expect(adapter.delete).toHaveBeenNthCalledWith(
      1,
      "menu-recognition",
      11,
    );
    await expect(response.json()).resolves.toEqual({
      processed: 1,
      failed: 1,
      skipped: 1,
    });
  });

  it("keeps retryable and transport failures for visibility redelivery", async () => {
    const messages = [
      { msgId: 21, message: { jobId: "job-retryable" } },
      { msgId: 22, message: { jobId: "job-transport" } },
    ];
    const adapter = queue(messages);
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ outcome: "retryable" }))
      .mockRejectedValueOnce(new Error("transport unavailable"));

    const response = await handleRecognitionQueueRequest(request(), {
      workerSecret: SECRET,
      internalBaseUrl: "http://next.test",
      queue: adapter,
      fetch,
    });

    expect(adapter.delete).not.toHaveBeenCalled();
    await expect(response.json()).resolves.toEqual({
      processed: 0,
      failed: 0,
      skipped: 0,
    });
  });

  it("does not delete malformed or non-success internal responses", async () => {
    const adapter = queue([
      { msgId: 31, message: { jobId: "job-bad-response" } },
    ]);

    await handleRecognitionQueueRequest(request(), {
      workerSecret: SECRET,
      internalBaseUrl: "http://next.test",
      queue: adapter,
      fetch: vi.fn().mockResolvedValue(new Response("unavailable", { status: 503 })),
    });

    expect(adapter.delete).not.toHaveBeenCalled();
  });
});
