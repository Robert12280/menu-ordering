import {
  assertRecognizedMenu,
  type RecognizedItem,
  type RecognizedMenu,
} from "../../../../shared/menu/recognition-contract";
import { readServerEnv } from "@/lib/env/server";
import { safeLogger } from "@/lib/observability/safe-logger";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/server";
import type { Json } from "@/types/database";
import type { VisionMenuExtractor } from "./extractor";
import { createVisionMenuExtractor } from "./extractor-factory";
import {
  RecognitionProviderError,
} from "./openai-extractor";

export type RecognitionProcessOutcome =
  | "completed"
  | "failed"
  | "retryable"
  | "skipped";

export interface ClaimedRecognitionJob {
  jobId: string;
  roomId: string;
  imageId: string;
  storagePath: string;
  processingToken: string;
  attemptCount: number;
}

export interface RecognitionPageState {
  jobId: string;
  position: number;
  status: "queued" | "processing" | "completed" | "failed";
  rawResult: RecognizedMenu | null;
}

export interface RecognitionJobStore {
  claim(jobId: string): Promise<
    | { outcome: "claimed"; job: ClaimedRecognitionJob }
    | { outcome: "busy" | "skipped" }
  >;
  createSignedImageUrl(
    storagePath: string,
    expiresInSeconds: number,
  ): Promise<string>;
  listRoomPages(roomId: string): Promise<RecognitionPageState[]>;
  complete(input: {
    jobId: string;
    processingToken: string;
    rawResult: RecognizedMenu;
    mergedDraft: RecognizedMenu | null;
  }): Promise<boolean>;
  fail(input: {
    jobId: string;
    processingToken: string;
    retryable: boolean;
    failureReason: string;
    mergedDraft: RecognizedMenu | null;
  }): Promise<{
    accepted: boolean;
    outcome: "retryable" | "failed";
  }>;
}

interface ClaimRpcRow {
  outcome: "claimed" | "busy" | "skipped";
  job_id: string | null;
  room_id: string | null;
  image_id: string | null;
  storage_path: string | null;
  processing_token: string | null;
  attempt_count: number | null;
}

interface PageRpcRow {
  job_id: string;
  position: number;
  status: RecognitionPageState["status"];
  raw_result: Json | null;
}

function asJson(value: RecognizedMenu | null): Json | null {
  return value as unknown as Json | null;
}

export function createSupabaseRecognitionJobStore(): RecognitionJobStore {
  const supabase = createServiceRoleSupabaseClient();

  return {
    async claim(jobId) {
      const { data, error } = await supabase.rpc("claim_recognition_job", {
        p_job_id: jobId,
      });
      if (error) throw error;

      const row = (data as ClaimRpcRow[] | null)?.[0];
      if (!row || row.outcome !== "claimed") {
        return { outcome: row?.outcome === "skipped" ? "skipped" : "busy" };
      }
      if (
        !row.job_id ||
        !row.room_id ||
        !row.image_id ||
        !row.storage_path ||
        !row.processing_token ||
        row.attempt_count === null
      ) {
        throw new Error("Recognition claim returned incomplete context.");
      }
      return {
        outcome: "claimed",
        job: {
          jobId: row.job_id,
          roomId: row.room_id,
          imageId: row.image_id,
          storagePath: row.storage_path,
          processingToken: row.processing_token,
          attemptCount: row.attempt_count,
        },
      };
    },

    async createSignedImageUrl(storagePath, expiresInSeconds) {
      const { data, error } = await supabase.storage
        .from("menu-images")
        .createSignedUrl(storagePath, expiresInSeconds);
      if (error || !data?.signedUrl) {
        throw error ?? new Error("Could not sign recognition image URL.");
      }
      return data.signedUrl;
    },

    async listRoomPages(roomId) {
      const { data, error } = await supabase.rpc("list_recognition_pages", {
        p_room_id: roomId,
      });
      if (error) throw error;

      return ((data as PageRpcRow[] | null) ?? []).map((row) => {
        let rawResult: RecognizedMenu | null = null;
        if (row.raw_result !== null) {
          assertRecognizedMenu(row.raw_result);
          rawResult = row.raw_result;
        }
        return {
          jobId: row.job_id,
          position: row.position,
          status: row.status,
          rawResult,
        };
      });
    },

    async complete(input) {
      const { data, error } = await supabase.rpc("complete_recognition_job", {
        p_job_id: input.jobId,
        p_processing_token: input.processingToken,
        p_raw_result: asJson(input.rawResult),
        p_merged_result: asJson(input.mergedDraft),
      });
      if (error) throw error;
      return data === true;
    },

    async fail(input) {
      const { data, error } = await supabase.rpc("fail_recognition_job", {
        p_job_id: input.jobId,
        p_processing_token: input.processingToken,
        p_retryable: input.retryable,
        p_failure_reason: input.failureReason,
        p_merged_result: asJson(input.mergedDraft),
      });
      if (error) throw error;
      if (data !== "retryable" && data !== "failed") {
        return { accepted: false, outcome: "retryable" };
      }
      return { accepted: true, outcome: data };
    },
  };
}

function normalizedLabel(value: string): string {
  return value.normalize("NFKC").trim().replace(/\s+/gu, " ").toLocaleLowerCase();
}

function normalizedItem(item: RecognizedItem): unknown {
  return {
    name: normalizedLabel(item.name),
    description:
      item.description === null ? null : normalizedLabel(item.description),
    basePriceTwd: item.basePriceTwd,
    optionGroups: item.optionGroups.map((group) => ({
      name: normalizedLabel(group.name),
      minSelect: group.minSelect,
      maxSelect: group.maxSelect,
      options: group.options.map((option) => ({
        name: normalizedLabel(option.name),
        priceDeltaTwd: option.priceDeltaTwd,
      })),
    })),
  };
}

export function mergeRecognizedPages(
  results: readonly RecognizedMenu[],
): RecognizedMenu {
  const categories: RecognizedMenu["categories"] = [];
  const categoryByName = new Map<string, RecognizedMenu["categories"][number]>();
  const warnings: RecognizedMenu["warnings"] = results.flatMap(
    (result) => result.warnings,
  );
  const warnedItemNames = new Set<string>();

  for (const result of results) {
    for (const sourceCategory of result.categories) {
      const categoryKey = normalizedLabel(sourceCategory.name);
      let category = categoryByName.get(categoryKey);
      if (!category) {
        category = { name: sourceCategory.name.trim(), items: [] };
        categoryByName.set(categoryKey, category);
        categories.push(category);
      }

      for (const item of sourceCategory.items) {
        const itemName = normalizedLabel(item.name);
        const fingerprint = JSON.stringify(normalizedItem(item));
        const sameNameItems = category.items.filter(
          (candidate) => normalizedLabel(candidate.name) === itemName,
        );
        if (
          sameNameItems.some(
            (candidate) => JSON.stringify(normalizedItem(candidate)) === fingerprint,
          )
        ) {
          continue;
        }

        if (sameNameItems.length > 0) {
          const warningKey = `${categoryKey}\u0000${itemName}`;
          if (!warnedItemNames.has(warningKey)) {
            warnings.push({
              code: "possible_duplicate",
              message: `同名品項「${item.name.trim()}」的價格或選項不同，請確認是否為重複品項。`,
            });
            warnedItemNames.add(warningKey);
          }
        }
        category.items.push(item);
      }
    }
  }

  return { schemaVersion: 1, categories, warnings };
}

function terminal(status: RecognitionPageState["status"]): boolean {
  return status === "completed" || status === "failed";
}

async function mergedDraftForTerminalTransition(
  store: RecognitionJobStore,
  job: ClaimedRecognitionJob,
  currentResult: RecognizedMenu | null,
): Promise<RecognizedMenu | null> {
  const pages = await store.listRoomPages(job.roomId);
  if (!pages.every((page) => page.jobId === job.jobId || terminal(page.status))) {
    return null;
  }

  const positionedResults = pages
    .filter(
      (page): page is RecognitionPageState & { rawResult: RecognizedMenu } =>
        page.jobId !== job.jobId &&
        page.status === "completed" &&
        page.rawResult !== null,
    )
    .map((page) => ({ position: page.position, result: page.rawResult }));
  if (currentResult) {
    positionedResults.push({
      position:
        pages.find((page) => page.jobId === job.jobId)?.position ??
        Number.MAX_SAFE_INTEGER,
      result: currentResult,
    });
  }
  positionedResults.sort((left, right) => left.position - right.position);
  const pageResults = positionedResults.map(({ result }) => result);
  const merged = mergeRecognizedPages(pageResults);
  const rawWarningKeys = new Set(
    pageResults.flatMap((result) =>
      result.warnings.map((warning) =>
        JSON.stringify([warning.code, warning.message]),
      ),
    ),
  );
  const generatedWarnings = merged.warnings.filter(
    (warning) =>
      !rawWarningKeys.has(JSON.stringify([warning.code, warning.message])),
  );

  return {
    ...merged,
    warnings: [...(currentResult?.warnings ?? []), ...generatedWarnings],
  };
}

export function createRecognitionJobProcessor(dependencies: {
  store: RecognitionJobStore;
  extractor: VisionMenuExtractor;
}) {
  return async function processRecognitionJob(
    jobId: string,
  ): Promise<{ outcome: RecognitionProcessOutcome }> {
    const claim = await dependencies.store.claim(jobId);
    if (claim.outcome !== "claimed") {
      return {
        outcome: claim.outcome === "skipped" ? "skipped" : "retryable",
      };
    }

    const job = claim.job;
    try {
      const currentPage = (await dependencies.store.listRoomPages(job.roomId))
        .find((page) => page.jobId === job.jobId);
      if (!currentPage) {
        throw new Error("Recognition job page position is unavailable.");
      }
      const imageUrl = await dependencies.store.createSignedImageUrl(
        job.storagePath,
        300,
      );
      const rawResult = await dependencies.extractor.extract({
        jobId: job.jobId,
        imageUrl,
        languageHints: ["zh-Hant", "en"],
        pagePosition: currentPage.position,
      });
      const mergedDraft = await mergedDraftForTerminalTransition(
        dependencies.store,
        job,
        rawResult,
      );
      const accepted = await dependencies.store.complete({
        jobId: job.jobId,
        processingToken: job.processingToken,
        rawResult,
        mergedDraft,
      });
      return { outcome: accepted ? "completed" : "retryable" };
    } catch (error) {
      if (!(error instanceof RecognitionProviderError)) throw error;
      safeLogger.error("recognition_job_failed", {
        jobId: job.jobId,
        attempt: job.attemptCount + 1,
        errorCode: error.code,
        status: error.retryable ? "retryable" : "failed",
      });

      const willBeTerminal = !error.retryable || job.attemptCount + 1 >= 3;
      const mergedDraft = willBeTerminal
        ? await mergedDraftForTerminalTransition(dependencies.store, job, null)
        : null;
      const failed = await dependencies.store.fail({
        jobId: job.jobId,
        processingToken: job.processingToken,
        retryable: error.retryable,
        failureReason: error.code,
        mergedDraft,
      });
      if (!failed.accepted) return { outcome: "retryable" };
      return { outcome: failed.outcome };
    }
  };
}

let productionProcessor:
  | ReturnType<typeof createRecognitionJobProcessor>
  | undefined;

export async function processRecognitionJob(
  jobId: string,
): Promise<{ outcome: RecognitionProcessOutcome }> {
  if (!productionProcessor) {
    const env = readServerEnv();
    productionProcessor = createRecognitionJobProcessor({
      store: createSupabaseRecognitionJobStore(),
      extractor: createVisionMenuExtractor(env),
    });
  }
  return productionProcessor(jobId);
}

export async function enqueueRecognition(jobId: string): Promise<void> {
  const env = readServerEnv();
  const response = await fetch(
    `${env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/recognize-menu-page`,
    {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-recognition-worker-secret": env.RECOGNITION_WORKER_SECRET,
      },
      body: JSON.stringify({ jobId }),
      signal: AbortSignal.timeout(5_000),
    },
  );
  if (!response.ok) {
    throw new Error("Recognition worker wake-up was not accepted.");
  }
}
