export function waitForRpcSchema(
  apiUrl: string,
  secretKey: string,
  options?: {
    deadlineMs?: number;
    fetchImpl?: typeof fetch;
    now?: () => number;
    requestTimeoutMs?: number;
    retryDelayMs?: number;
    sleep?: (delayMs: number) => Promise<unknown>;
  },
): Promise<void>;
