import { safeLogger } from "../../../src/lib/observability/safe-logger.ts";

export interface CleanupClaim {
  roomId: string;
  claimToken: string;
  storagePrefix: string;
}

export interface CleanupCounts {
  claimed: number;
  deleted: number;
  retried: number;
  failed: number;
}

export interface CleanupDatabaseAdapter {
  claimExpiredRooms(limit: number): Promise<CleanupClaim[]>;
  finalizeExpiredRoom(roomId: string, claimToken: string): Promise<boolean>;
}

export interface StorageObject {
  name: string;
}

export interface CleanupStorageAdapter {
  list(prefix: string, limit: number): Promise<StorageObject[]>;
  remove(paths: string[]): Promise<void>;
}

interface CleanupDependencies {
  cronSecret: string;
  database: CleanupDatabaseAdapter;
  storage: CleanupStorageAdapter;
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

async function clearRoomPrefix(
  storage: CleanupStorageAdapter,
  storagePrefix: string,
): Promise<boolean> {
  for (;;) {
    const objects = await storage.list(storagePrefix, 100);
    if (objects.length === 0) return true;
    await storage.remove(objects.map((object) => object.name));
    if (objects.length < 100) {
      const remaining = await storage.list(storagePrefix, 100);
      return remaining.length === 0;
    }
  }
}

export async function handleCleanupExpiredRoomsRequest(
  request: Request,
  dependencies: CleanupDependencies,
): Promise<Response> {
  if (
    request.method !== "POST" ||
    dependencies.cronSecret.length === 0 ||
    !constantTimeEqual(
      request.headers.get("x-cleanup-cron-secret") ?? "",
      dependencies.cronSecret,
    )
  ) {
    return Response.json(
      { error: { code: "unauthorized" } },
      { status: 401 },
    );
  }

  let claims: CleanupClaim[];
  try {
    claims = await dependencies.database.claimExpiredRooms(50);
  } catch {
    safeLogger.error("cleanup_claim_failed", {
      errorCode: "cleanup_claim_failed",
      status: "failed",
    });
    return Response.json(
      { claimed: 0, deleted: 0, retried: 0, failed: 0 },
      { status: 503 },
    );
  }

  const counts: CleanupCounts = {
    claimed: claims.length,
    deleted: 0,
    retried: 0,
    failed: 0,
  };

  for (const claim of claims) {
    try {
      const storageCleared = await clearRoomPrefix(
        dependencies.storage,
        claim.storagePrefix,
      );

      if (!storageCleared) {
        counts.retried += 1;
        continue;
      }

      const finalized = await dependencies.database.finalizeExpiredRoom(
        claim.roomId,
        claim.claimToken,
      );

      if (finalized) {
        counts.deleted += 1;
      } else {
        counts.retried += 1;
      }
    } catch {
      safeLogger.error("cleanup_room_failed", {
        roomId: claim.roomId,
        errorCode: "cleanup_room_failed",
        status: "failed",
      });
      counts.failed += 1;
    }
  }

  return Response.json(counts, { status: 200 });
}

function createDatabaseAdapter(input: {
  supabaseUrl: string;
  serviceRoleKey: string;
  fetch: typeof fetch;
}): CleanupDatabaseAdapter {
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

    if (!response.ok) {
      throw new Error(`Cleanup RPC ${name} failed.`);
    }

    return (await response.json()) as T;
  }

  return {
    async claimExpiredRooms(limit) {
      const data = await rpc<Array<Record<string, unknown>>>("claim_expired_rooms", {
        p_batch_size: limit,
      });

      return data.flatMap((row) => {
        const roomId = row.room_id;
        const claimToken = row.claim_token;
        const storagePrefix = row.storage_prefix;

        return typeof roomId === "string"
          && typeof claimToken === "string"
          && typeof storagePrefix === "string"
          ? [{ roomId, claimToken, storagePrefix }]
          : [];
      });
    },
    async finalizeExpiredRoom(roomId, claimToken) {
      const data = await rpc<boolean>("finalize_expired_room", {
        p_room_id: roomId,
        p_claim_token: claimToken,
      });
      return data === true;
    },
  };
}

export function createStorageAdapter(input: {
  supabaseUrl: string;
  serviceRoleKey: string;
  fetch: typeof fetch;
}): CleanupStorageAdapter {
  return {
    async list(prefix, limit) {
      const response = await input.fetch(
        `${input.supabaseUrl}/storage/v1/object/list/menu-images`,
        {
          method: "POST",
          headers: {
            apikey: input.serviceRoleKey,
            authorization: `Bearer ${input.serviceRoleKey}`,
            "content-type": "application/json",
          },
          body: JSON.stringify({
            prefix,
            limit,
            offset: 0,
          }),
        },
      );

      if (!response.ok) {
        throw new Error("Cleanup storage list failed.");
      }

      const data = (await response.json()) as Array<Record<string, unknown>>;
      return data.flatMap((object) =>
        typeof object.name === "string"
          ? [{ name: `${prefix}${object.name}` }]
          : []
      );
    },
    async remove(paths) {
      if (paths.length === 0) return;
      const response = await input.fetch(
        `${input.supabaseUrl}/storage/v1/object/menu-images`,
        {
          method: "DELETE",
          headers: {
            apikey: input.serviceRoleKey,
            authorization: `Bearer ${input.serviceRoleKey}`,
            "content-type": "application/json",
          },
          body: JSON.stringify({
            prefixes: paths,
          }),
        },
      );

      if (!response.ok) {
        throw new Error("Cleanup storage remove failed.");
      }
    },
  };
}

const denoRuntime = (globalThis as typeof globalThis & { Deno?: DenoRuntime }).Deno;

if (denoRuntime) {
  const supabaseUrl = denoRuntime.env.get("SUPABASE_URL") ?? "";
  const serviceRoleKey = denoRuntime.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  const cronSecret = denoRuntime.env.get("CLEANUP_CRON_SECRET") ?? "";

  denoRuntime.serve((request) =>
    handleCleanupExpiredRoomsRequest(request, {
      cronSecret,
      database: createDatabaseAdapter({
        supabaseUrl,
        serviceRoleKey,
        fetch,
      }),
      storage: createStorageAdapter({
        supabaseUrl,
        serviceRoleKey,
        fetch,
      }),
    }),
  );
}
