export interface RecognitionQueueMessage {
  msgId: number;
  message: { jobId: string };
}

export interface RecognitionQueueAdapter {
  read(
    queueName: "menu-recognition",
    visibilitySeconds: 330,
    quantity: 4,
  ): Promise<RecognitionQueueMessage[]>;
  delete(queueName: "menu-recognition", msgId: number): Promise<void>;
}

interface ConsumerDependencies {
  workerSecret: string;
  internalBaseUrl: string;
  queue: RecognitionQueueAdapter;
  fetch: typeof fetch;
}

interface DenoRuntime {
  env: { get(name: string): string | undefined };
  serve(handler: (request: Request) => Promise<Response>): void;
}

function constantTimeEqual(actual: string, expected: string): boolean {
  let difference = actual.length ^ expected.length;
  for (let index = 0; index < expected.length; index += 1) {
    difference |= expected.charCodeAt(index) ^ (actual.charCodeAt(index) || 0);
  }
  return difference === 0;
}

function countsResponse(
  counts: { processed: number; failed: number; skipped: number },
  status = 200,
): Response {
  return Response.json(counts, { status });
}

export async function handleRecognitionQueueRequest(
  request: Request,
  dependencies: ConsumerDependencies,
): Promise<Response> {
  if (
    request.method !== "POST" ||
    dependencies.workerSecret.length === 0 ||
    !constantTimeEqual(
      request.headers.get("x-recognition-worker-secret") ?? "",
      dependencies.workerSecret,
    )
  ) {
    return Response.json(
      { error: { code: "unauthorized" } },
      { status: 401 },
    );
  }

  let messages: RecognitionQueueMessage[];
  try {
    messages = (
      await dependencies.queue.read("menu-recognition", 330, 4)
    ).slice(0, 4);
  } catch {
    return countsResponse({ processed: 0, failed: 0, skipped: 0 }, 503);
  }

  const counts = { processed: 0, failed: 0, skipped: 0 };
  const internalBaseUrl = dependencies.internalBaseUrl.replace(/\/+$/u, "");

  for (const queueMessage of messages) {
    if (
      !Number.isSafeInteger(queueMessage.msgId) ||
      typeof queueMessage.message?.jobId !== "string"
    ) {
      continue;
    }

    try {
      const response = await dependencies.fetch(
        `${internalBaseUrl}/api/internal/recognition-jobs/${encodeURIComponent(queueMessage.message.jobId)}`,
        {
          method: "POST",
          headers: {
            "x-recognition-worker-secret": dependencies.workerSecret,
          },
        },
      );
      if (!response.ok) continue;

      const payload: unknown = await response.json();
      const outcome =
        typeof payload === "object" && payload !== null
          ? Reflect.get(payload, "outcome")
          : undefined;
      if (
        outcome !== "completed" &&
        outcome !== "failed" &&
        outcome !== "skipped"
      ) {
        continue;
      }

      await dependencies.queue.delete("menu-recognition", queueMessage.msgId);
      if (outcome === "completed") counts.processed += 1;
      if (outcome === "failed") counts.failed += 1;
      if (outcome === "skipped") counts.skipped += 1;
    } catch {
      // The original message remains hidden until its visibility lease expires.
    }
  }

  return countsResponse(counts);
}

function createRestQueueAdapter(input: {
  supabaseUrl: string;
  serviceRoleKey: string;
  fetch: typeof fetch;
}): RecognitionQueueAdapter {
  async function rpc<T>(name: string, body: object): Promise<T> {
    const response = await input.fetch(
      `${input.supabaseUrl}/rest/v1/rpc/${name}`,
      {
        method: "POST",
        headers: {
          apikey: input.serviceRoleKey,
          authorization: `Bearer ${input.serviceRoleKey}`,
          "content-type": "application/json",
        },
        body: JSON.stringify(body),
      },
    );
    if (!response.ok) throw new Error("Recognition queue RPC failed.");
    return (await response.json()) as T;
  }

  return {
    async read() {
      const rows = await rpc<Array<{ msg_id: number; message: unknown }>>(
        "read_recognition_queue",
        {},
      );
      return rows.flatMap((row) => {
        const jobId =
          typeof row.message === "object" && row.message !== null
            ? Reflect.get(row.message, "jobId")
            : undefined;
        return typeof jobId === "string"
          ? [{ msgId: row.msg_id, message: { jobId } }]
          : [];
      });
    },
    async delete(_queueName, msgId) {
      const deleted = await rpc<boolean>(
        "delete_recognition_queue_message",
        { p_msg_id: msgId },
      );
      if (!deleted) throw new Error("Recognition queue delete was rejected.");
    },
  };
}

const denoRuntime = (globalThis as typeof globalThis & { Deno?: DenoRuntime })
  .Deno;

if (denoRuntime) {
  const workerSecret = denoRuntime.env.get("RECOGNITION_WORKER_SECRET") ?? "";
  const internalBaseUrl = denoRuntime.env.get("APP_INTERNAL_URL") ?? "";
  const supabaseUrl = denoRuntime.env.get("SUPABASE_URL") ?? "";
  const serviceRoleKey = denoRuntime.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  const queue = createRestQueueAdapter({
    supabaseUrl,
    serviceRoleKey,
    fetch,
  });

  denoRuntime.serve((request) =>
    handleRecognitionQueueRequest(request, {
      workerSecret,
      internalBaseUrl,
      queue,
      fetch,
    }),
  );
}
