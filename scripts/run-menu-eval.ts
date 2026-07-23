import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import type { RecognizedMenu } from "../shared/menu/recognition-contract";
import { MENU_EVAL_CASE_IDS, type MenuEvalCaseId } from "../eval/menu/cases";
import {
  computeCaseMetrics,
  evaluateThresholds,
  type CaseMetrics,
} from "./lib/menu-eval-metrics";

const GENERATED_DIR = path.resolve("eval/menu/generated");
const EXPECTED_DIR = path.resolve("eval/menu/expected");
const REPORT_PATH = path.resolve("artifacts/menu-eval/report.json");
const MAX_CONCURRENCY = 2;

export type CaseStatus = "passed" | "failed";
export type EvalStatus = "passed" | "failed" | "refused";
export type EvalErrorCode =
  | "missing_opt_in"
  | "expected_read_failed"
  | "fixture_read_failed"
  | "provider_load_failed"
  | "provider_extract_failed"
  | "metrics_failed"
  | "report_write_failed"
  | "unexpected_error";

export interface CaseReportEntry {
  caseId: MenuEvalCaseId;
  status: CaseStatus;
  durationMs: number;
  groupDurationMs: number;
  errorCode: EvalErrorCode | null;
  metrics: CaseMetrics;
  thresholdFlags: {
    namePriceAccuracy: boolean;
    manualRebuild: boolean;
    durationP90: boolean;
  };
}

export interface EvalReport {
  status: EvalStatus;
  refusalReason?: string;
  errorCode: EvalErrorCode | null;
  aggregate?: ReturnType<typeof evaluateThresholds>;
  cases: CaseReportEntry[];
}

export interface EvalIo {
  readExpected(caseId: MenuEvalCaseId): Promise<RecognizedMenu>;
  readFixture(caseId: MenuEvalCaseId): Promise<Buffer>;
  writeReport(report: EvalReport): Promise<void>;
  now(): number;
}

interface ExtractorInput {
  jobId: string;
  imageUrl: string;
  languageHints: readonly ["zh-Hant", "en"];
}

interface EvalExtractor {
  extract(input: ExtractorInput): Promise<RecognizedMenu>;
}

export interface LoadedProvider {
  createExtractor(apiKey: string): EvalExtractor;
}

export type EvalProviderFactory = () => Promise<LoadedProvider>;

interface RunMenuEvalArgs {
  env: Partial<Record<"RUN_PAID_EVAL" | "OPENAI_API_KEY", string | undefined>>;
  io?: EvalIo;
  loadProvider?: EvalProviderFactory;
}

interface RunMenuEvalResult {
  exitCode: number;
  report: EvalReport;
}

class EvalRunnerError extends Error {
  constructor(readonly code: EvalErrorCode) {
    super(code);
    this.name = "EvalRunnerError";
  }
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

function isObjectLike(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function detectProviderErrorCode(error: unknown): EvalErrorCode | null {
  if (!isObjectLike(error)) {
    return null;
  }

  const code = error.code;
  return typeof code === "string" &&
    [
      "timeout",
      "rate_limited",
      "provider_unavailable",
      "refusal",
      "invalid_schema",
    ].includes(code)
    ? "provider_extract_failed"
    : null;
}

function createFailureCaseMetrics(
  caseId: MenuEvalCaseId,
  durationMs: number,
  groupDurationMs = durationMs,
): CaseMetrics {
  return {
    caseId,
    namePriceAccuracy: 0,
    optionRelationAccuracy: 0,
    durationMs,
    groupDurationMs,
    matchedNamePriceCount: 0,
    totalExpectedItems: 0,
    manualRebuild: {
      passes: false,
      newItemCount: 1,
      extraItemCount: 0,
      editCount: 6,
    },
  };
}

function defaultIo(): EvalIo {
  return {
    async readExpected(caseId) {
      const buffer = await readFile(
        path.join(EXPECTED_DIR, `${caseId}.json`),
        "utf8",
      );
      return JSON.parse(buffer) as RecognizedMenu;
    },
    readFixture(caseId) {
      return readFile(path.join(GENERATED_DIR, `${caseId}.png`));
    },
    async writeReport(report) {
      await mkdir(path.dirname(REPORT_PATH), { recursive: true });
      await writeFile(REPORT_PATH, `${JSON.stringify(report, null, 2)}\n`);
    },
    now() {
      return Date.now();
    },
  };
}

async function loadDefaultProviderFactory(): Promise<LoadedProvider> {
  const [{ default: OpenAI }, { OpenAiVisionMenuExtractor }] = await Promise.all([
    import("openai"),
    import("../src/features/menu/server/openai-extractor"),
  ]);

  return {
    createExtractor(apiKey: string) {
      return new OpenAiVisionMenuExtractor(new OpenAI({ apiKey }));
    },
  };
}

async function writeSanitizedReport(io: EvalIo, report: EvalReport) {
  try {
    await io.writeReport(report);
  } catch {
    throw new EvalRunnerError("report_write_failed");
  }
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

export function createRefusalReport(): EvalReport {
  return {
    status: "refused",
    refusalReason:
      "RUN_PAID_EVAL=1 and OPENAI_API_KEY are both required before constructing the provider.",
    errorCode: "missing_opt_in",
    cases: [],
  };
}

interface CaseOutcome {
  caseId: MenuEvalCaseId;
  status: CaseStatus;
  errorCode: EvalErrorCode | null;
  durationMs: number;
  expected: RecognizedMenu;
  predicted: RecognizedMenu;
}

function determineReadFailureCode(
  error: unknown,
  stage: "expected" | "fixture",
): EvalErrorCode {
  if (stage === "expected") {
    return "expected_read_failed";
  }
  return "fixture_read_failed";
}

async function evaluateCaseSafely(
  caseId: MenuEvalCaseId,
  io: EvalIo,
  extractor: EvalExtractor,
): Promise<CaseOutcome> {
  const startedAt = io.now();

  try {
    const expected = await io.readExpected(caseId);
    const fixture = await io.readFixture(caseId);
    const predicted = await extractor.extract({
      jobId: `menu-eval-${caseId}`,
      imageUrl: toDataUrl(fixture),
      languageHints: ["zh-Hant", "en"],
    });

    return {
      caseId,
      status: "passed",
      errorCode: null,
      durationMs: io.now() - startedAt,
      expected,
      predicted,
    };
  } catch (error) {
    const durationMs = io.now() - startedAt;
    const errorCode = detectProviderErrorCode(error);
    if (errorCode) {
      const expected = await io.readExpected(caseId).catch(() => createEmptyMenu());
      return {
        caseId,
        status: "failed",
        errorCode,
        durationMs,
        expected,
        predicted: createEmptyMenu(),
      };
    }

    try {
      const expected = await io.readExpected(caseId);
      try {
        await io.readFixture(caseId);
      } catch {
        return {
          caseId,
          status: "failed",
          errorCode: determineReadFailureCode(error, "fixture"),
          durationMs,
          expected,
          predicted: createEmptyMenu(),
        };
      }
    } catch {
      return {
        caseId,
        status: "failed",
        errorCode: determineReadFailureCode(error, "expected"),
        durationMs,
        expected: createEmptyMenu(),
        predicted: createEmptyMenu(),
      };
    }

    return {
      caseId,
      status: "failed",
      errorCode: "unexpected_error",
      durationMs,
      expected: createEmptyMenu(),
      predicted: createEmptyMenu(),
    };
  }
}

export async function runMenuEval({
  env,
  io = defaultIo(),
  loadProvider = loadDefaultProviderFactory,
}: RunMenuEvalArgs): Promise<RunMenuEvalResult> {
  const hasOptIn = env.RUN_PAID_EVAL === "1";
  const apiKey = env.OPENAI_API_KEY;

  if (!hasOptIn || !apiKey) {
    const report = createRefusalReport();
    await writeSanitizedReport(io, report);
    return { exitCode: 1, report };
  }

  let extractor: EvalExtractor;
  try {
    extractor = (await loadProvider()).createExtractor(apiKey);
  } catch {
    const report: EvalReport = {
      status: "failed",
      errorCode: "provider_load_failed",
      cases: MENU_EVAL_CASE_IDS.map((caseId) => ({
        caseId,
        status: "failed",
        errorCode: "provider_load_failed",
        durationMs: 0,
        groupDurationMs: 0,
        metrics: createFailureCaseMetrics(caseId, 0, 0),
        thresholdFlags: {
          namePriceAccuracy: false,
          manualRebuild: false,
          durationP90: true,
        },
      })),
      aggregate: evaluateThresholds(
        MENU_EVAL_CASE_IDS.map((caseId) => createFailureCaseMetrics(caseId, 0, 0)),
      ),
    };
    await writeSanitizedReport(io, report);
    return { exitCode: 1, report };
  }

  const results = new Map<MenuEvalCaseId, CaseOutcome>();

  await runWithConcurrency(MENU_EVAL_CASE_IDS, async (caseId) => {
    const result = await evaluateCaseSafely(caseId, io, extractor);
    results.set(caseId, result);
  });

  const durationLookup = new Map<MenuEvalCaseId, Pick<CaseMetrics, "durationMs">>();
  for (const caseId of MENU_EVAL_CASE_IDS) {
    const result = results.get(caseId);
    if (!result) {
      durationLookup.set(caseId, { durationMs: 0 });
      continue;
    }
    durationLookup.set(caseId, { durationMs: result.durationMs });
  }

  const groupDurations = groupDurationByCaseId(durationLookup);
  const caseEntries: CaseReportEntry[] = MENU_EVAL_CASE_IDS.map((caseId) => {
    const result = results.get(caseId) ?? {
      caseId,
      status: "failed",
      errorCode: "unexpected_error" as const,
      durationMs: 0,
      expected: createEmptyMenu(),
      predicted: createEmptyMenu(),
    };

    let metrics: CaseMetrics;
    try {
      metrics =
        result.errorCode === null
          ? computeCaseMetrics(
              caseId,
              result.expected,
              result.predicted,
              result.durationMs,
              groupDurations.get(caseId) ?? result.durationMs,
            )
          : createFailureCaseMetrics(
              caseId,
              result.durationMs,
              groupDurations.get(caseId) ?? result.durationMs,
            );
    } catch {
      metrics = createFailureCaseMetrics(
        caseId,
        result.durationMs,
        groupDurations.get(caseId) ?? result.durationMs,
      );
      result.status = "failed";
      result.errorCode = "metrics_failed";
    }

    return {
      caseId,
      status: result.status,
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
    caseEntries.every((entry) => entry.errorCode === null) &&
    aggregate.namePriceAccuracy >= 0.9 &&
    aggregate.manualRebuildRate >= 0.8 &&
    aggregate.p90DurationMs <= 30_000;

  const report: EvalReport = {
    status: passed ? "passed" : "failed",
    errorCode: passed ? null : caseEntries.some((entry) => entry.errorCode !== null)
      ? "unexpected_error"
      : null,
    aggregate,
    cases: caseEntries,
  };

  await writeSanitizedReport(io, report);

  return {
    exitCode: passed ? 0 : 1,
    report,
  };
}

async function main() {
  try {
    const result = await runMenuEval({
      env: {
        RUN_PAID_EVAL: process.env.RUN_PAID_EVAL,
        OPENAI_API_KEY: process.env.OPENAI_API_KEY,
      },
    });
    if (result.report.status === "refused") {
      process.stderr.write(
        "Refusing paid menu eval without RUN_PAID_EVAL=1 and OPENAI_API_KEY.\n",
      );
    }
    process.exitCode = result.exitCode;
  } catch (error) {
    const io = defaultIo();
    const errorCode =
      error instanceof EvalRunnerError ? error.code : "unexpected_error";
    try {
      await io.writeReport({
        status: "failed",
        errorCode,
        cases: [],
      });
    } catch {
      // Nothing else can be persisted safely if report writing fails.
    }
    process.stderr.write(`${errorCode}\n`);
    process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  void main();
}
