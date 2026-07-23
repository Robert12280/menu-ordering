import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import OpenAI from "openai";
import type { RecognizedMenu } from "../shared/menu/recognition-contract";
import { MENU_EVAL_CASE_IDS, type MenuEvalCaseId } from "../eval/menu/cases";
import {
  computeCaseMetrics,
  evaluateThresholds,
  type CaseMetrics,
} from "./lib/menu-eval-metrics";
import {
  OpenAiVisionMenuExtractor,
  RecognitionProviderError,
} from "../src/features/menu/server/openai-extractor";

const GENERATED_DIR = path.resolve("eval/menu/generated");
const EXPECTED_DIR = path.resolve("eval/menu/expected");
const REPORT_PATH = path.resolve("artifacts/menu-eval/report.json");
const MAX_CONCURRENCY = 2;

interface CaseReportEntry {
  caseId: MenuEvalCaseId;
  status: "passed" | "failed";
  durationMs: number;
  groupDurationMs: number;
  errorCode: string | null;
  metrics: CaseMetrics;
  thresholdFlags: {
    namePriceAccuracy: boolean;
    manualRebuild: boolean;
    durationP90: boolean;
  };
}

interface EvalReport {
  status: "passed" | "failed" | "refused";
  refusalReason?: string;
  aggregate?: ReturnType<typeof evaluateThresholds>;
  cases: CaseReportEntry[];
}

function createEmptyMenu(): RecognizedMenu {
  return {
    schemaVersion: 1,
    categories: [],
    warnings: [],
  };
}

function toDataUrl(buffer: Buffer): string {
  return `data:image/png;base64,${buffer.toString("base64")}`;
}

async function readExpected(caseId: MenuEvalCaseId): Promise<RecognizedMenu> {
  const buffer = await readFile(path.join(EXPECTED_DIR, `${caseId}.json`), "utf8");
  return JSON.parse(buffer) as RecognizedMenu;
}

async function readFixture(caseId: MenuEvalCaseId): Promise<Buffer> {
  return readFile(path.join(GENERATED_DIR, `${caseId}.png`));
}

function sanitizeErrorCode(error: unknown): string {
  if (error instanceof RecognitionProviderError) {
    return error.code;
  }
  return "unexpected_error";
}

async function writeReport(report: EvalReport) {
  await mkdir(path.dirname(REPORT_PATH), { recursive: true });
  await writeFile(REPORT_PATH, `${JSON.stringify(report, null, 2)}\n`);
}

function groupDurationByCaseId(
  caseMetrics: Map<MenuEvalCaseId, Pick<CaseMetrics, "durationMs">>,
) {
  const durations = new Map<MenuEvalCaseId, number>();

  for (let start = 0; start < MENU_EVAL_CASE_IDS.length; start += 3) {
    const group = MENU_EVAL_CASE_IDS.slice(start, start + 3);
    const groupDuration = Math.max(
      ...group.map((caseId) => caseMetrics.get(caseId)?.durationMs ?? 0),
    );
    for (const caseId of group) {
      durations.set(caseId, groupDuration);
    }
  }

  return durations;
}

async function runWithConcurrency<T>(
  values: readonly T[],
  worker: (value: T) => Promise<void>,
) {
  let cursor = 0;

  await Promise.all(
    Array.from({ length: Math.min(MAX_CONCURRENCY, values.length) }, async () => {
      while (cursor < values.length) {
        const current = values[cursor];
        cursor += 1;
        if (current !== undefined) {
          await worker(current);
        }
      }
    }),
  );
}

async function main() {
  const hasOptIn = process.env.RUN_PAID_EVAL === "1";
  const apiKey = process.env.OPENAI_API_KEY;

  if (!hasOptIn || !apiKey) {
    await writeReport({
      status: "refused",
      refusalReason:
        "RUN_PAID_EVAL=1 and OPENAI_API_KEY are both required before constructing the provider.",
      cases: [],
    });
    process.stderr.write("Refusing paid menu eval without RUN_PAID_EVAL=1 and OPENAI_API_KEY.\n");
    process.exitCode = 1;
    return;
  }

  const extractor = new OpenAiVisionMenuExtractor(new OpenAI({ apiKey }));
  const results = new Map<
    MenuEvalCaseId,
    { durationMs: number; expected: RecognizedMenu; predicted: RecognizedMenu; errorCode: string | null }
  >();

  await runWithConcurrency(MENU_EVAL_CASE_IDS, async (caseId) => {
    const expected = await readExpected(caseId);
    const fixture = await readFixture(caseId);
    const startedAt = Date.now();

    try {
      const predicted = await extractor.extract({
        jobId: `menu-eval-${caseId}`,
        imageUrl: toDataUrl(fixture),
        languageHints: ["zh-Hant", "en"],
      });
      results.set(caseId, {
        durationMs: Date.now() - startedAt,
        expected,
        predicted,
        errorCode: null,
      });
    } catch (error) {
      results.set(caseId, {
        durationMs: Date.now() - startedAt,
        expected,
        predicted: createEmptyMenu(),
        errorCode: sanitizeErrorCode(error),
      });
    }
  });

  const durationLookup = new Map<MenuEvalCaseId, Pick<CaseMetrics, "durationMs">>();
  for (const caseId of MENU_EVAL_CASE_IDS) {
    const result = results.get(caseId);
    if (!result) {
      throw new Error(`Missing eval result for case ${caseId}`);
    }
    durationLookup.set(caseId, { durationMs: result.durationMs });
  }

  const groupDurations = groupDurationByCaseId(durationLookup);
  const caseEntries: CaseReportEntry[] = MENU_EVAL_CASE_IDS.map((caseId) => {
    const result = results.get(caseId)!;
    const metrics = computeCaseMetrics(
      caseId,
      result.expected,
      result.predicted,
      result.durationMs,
      groupDurations.get(caseId) ?? result.durationMs,
    );

    return {
      caseId,
      status: result.errorCode === null ? "passed" : "failed",
      durationMs: result.durationMs,
      groupDurationMs: metrics.groupDurationMs,
      errorCode: result.errorCode,
      metrics,
      thresholdFlags: {
        namePriceAccuracy: metrics.namePriceAccuracy >= 0.9,
        manualRebuild: metrics.manualRebuild.passes,
        durationP90: metrics.groupDurationMs <= 30_000,
      },
    };
  });

  const aggregate = evaluateThresholds(caseEntries.map((entry) => entry.metrics));
  const passed =
    aggregate.namePriceAccuracy >= 0.9 &&
    aggregate.manualRebuildRate >= 0.8 &&
    aggregate.p90DurationMs <= 30_000;

  await writeReport({
    status: passed ? "passed" : "failed",
    aggregate,
    cases: caseEntries,
  });

  if (!passed) {
    process.exitCode = 1;
  }
}

main().catch(async (error: unknown) => {
  await writeReport({
    status: "failed",
    refusalReason: error instanceof Error ? error.message : String(error),
    cases: [],
  });
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});
