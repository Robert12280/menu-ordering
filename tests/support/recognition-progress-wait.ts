interface RecognitionProgressSnapshot {
  status: string | null;
  attemptCount: string | null;
}

interface WaitForRecognitionCompletionInput {
  pageNumber: number;
  read: () => Promise<RecognitionProgressSnapshot>;
  timeoutMs: number;
  intervalMs?: number;
  now?: () => number;
  sleep?: (delay: number) => Promise<void>;
}

function safeAttemptCount(value: string | null) {
  return value !== null && /^\d+$/u.test(value) ? value : "unknown";
}

export async function waitForRecognitionCompletion({
  pageNumber,
  read,
  timeoutMs,
  intervalMs = 250,
  now = Date.now,
  sleep = (delay) => new Promise((resolve) => setTimeout(resolve, delay)),
}: WaitForRecognitionCompletionInput): Promise<void> {
  const deadline = now() + timeoutMs;

  while (true) {
    const progress = await read();
    if (progress.status === "failed") {
      throw new Error(
        `Recognition page ${pageNumber} failed (status=failed, attempts=${safeAttemptCount(progress.attemptCount)}).`,
      );
    }
    if (progress.status === "completed") return;

    const remaining = deadline - now();
    if (remaining <= 0) {
      throw new Error(
        `Recognition page ${pageNumber} did not complete before timeout.`,
      );
    }
    await sleep(Math.min(intervalMs, remaining));
  }
}
