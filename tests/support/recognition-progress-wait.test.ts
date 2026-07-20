import { describe, expect, it, vi } from "vitest";
import { waitForRecognitionCompletion } from "./recognition-progress-wait";

describe("waitForRecognitionCompletion", () => {
  it("fails immediately with only safe page progress metadata", async () => {
    const read = vi.fn().mockResolvedValue({
      status: "failed",
      attemptCount: "3",
      code: "provider_secret_code",
      message: "sensitive provider message",
      path: "/private/image/path",
      token: "sensitive-token",
    });

    const result = waitForRecognitionCompletion({
      pageNumber: 2,
      read,
      sleep: vi.fn(),
      timeoutMs: 60_000,
    });

    await expect(result).rejects.toThrow(
      "Recognition page 2 failed (status=failed, attempts=3).",
    );
    await expect(result).rejects.not.toThrow(
      /provider_secret_code|sensitive|private|token/u,
    );
    expect(read).toHaveBeenCalledTimes(1);
  });

  it("resolves as soon as the page completes", async () => {
    const read = vi
      .fn()
      .mockResolvedValueOnce({ status: "processing", attemptCount: "1" })
      .mockResolvedValueOnce({ status: "completed", attemptCount: "1" });
    let clock = 0;

    await expect(
      waitForRecognitionCompletion({
        pageNumber: 1,
        read,
        now: () => clock,
        sleep: vi.fn(async (delay) => {
          clock += delay;
        }),
        timeoutMs: 1_000,
      }),
    ).resolves.toBeUndefined();
    expect(read).toHaveBeenCalledTimes(2);
  });

  it("uses timeout only when progress never becomes terminal", async () => {
    const read = vi.fn().mockResolvedValue({
      status: "processing",
      attemptCount: "1",
    });
    let clock = 0;

    await expect(
      waitForRecognitionCompletion({
        intervalMs: 10,
        pageNumber: 1,
        read,
        now: () => clock,
        sleep: vi.fn(async (delay) => {
          clock += delay;
        }),
        timeoutMs: 20,
      }),
    ).rejects.toThrow(
      "Recognition page 1 did not complete before timeout.",
    );
    expect(read).toHaveBeenCalledTimes(3);
  });
});
