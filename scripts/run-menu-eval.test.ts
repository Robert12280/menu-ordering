import { describe, expect, it, vi } from "vitest";
import type { RecognizedMenu } from "../shared/menu/recognition-contract";
import { MENU_EVAL_CASE_IDS } from "../eval/menu/cases";
import {
  createRefusalReport,
  runMenuEval,
  type EvalIo,
  type EvalProviderFactory,
} from "./run-menu-eval";

function createMenu(name: string): RecognizedMenu {
  return {
    schemaVersion: 1,
    categories: [
      {
        name: "主餐",
        items: [
          {
            name,
            description: null,
            basePriceTwd: 100,
            optionGroups: [],
          },
        ],
      },
    ],
    warnings: [],
  };
}

function createEvalIo(overrides: Partial<EvalIo> = {}): EvalIo {
  return {
    readExpected: vi.fn(async (caseId) => createMenu(`expected-${caseId}`)),
    readFixture: vi.fn(async (caseId) => Buffer.from(`fixture-${caseId}`)),
    writeReport: vi.fn(async () => undefined),
    now: vi.fn(() => 1_000),
    ...overrides,
  };
}

describe("createRefusalReport", () => {
  it("builds a sanitized fast-fail report without provider data", () => {
    expect(createRefusalReport()).toEqual({
      status: "refused",
      refusalReason:
        "RUN_PAID_EVAL=1 and OPENAI_API_KEY are both required before constructing the provider.",
      errorCode: "missing_opt_in",
      cases: [],
    });
  });
});

describe("runMenuEval", () => {
  it("does not load or construct the provider when opt-in or key is missing", async () => {
    const io = createEvalIo();
    const loadProvider = vi.fn<EvalProviderFactory>().mockResolvedValue({
      createExtractor: vi.fn(),
    });

    const result = await runMenuEval({
      env: {},
      io,
      loadProvider,
    });

    expect(loadProvider).not.toHaveBeenCalled();
    expect(io.readExpected).not.toHaveBeenCalled();
    expect(io.readFixture).not.toHaveBeenCalled();
    expect(io.writeReport).toHaveBeenCalledWith(
      expect.objectContaining({
        status: "refused",
        errorCode: "missing_opt_in",
      }),
    );
    expect(result.exitCode).toBe(1);
  });

  it("keeps later cases running after a single-case read failure and sanitizes report contents", async () => {
    let tick = 0;
    const io = createEvalIo({
      readExpected: vi.fn(async (caseId) => {
        if (caseId === "02") {
          throw new Error("secret-path /tmp/private OPENAI_API_KEY=sk-live");
        }
        return createMenu(`expected-${caseId}`);
      }),
      now: vi.fn(() => {
        tick += 100;
        return tick;
      }),
    });
    const extractor = {
      extract: vi.fn(async ({ jobId }: { jobId: string }) =>
        createMenu(`predicted-${jobId}`),
      ),
    };
    const loadProvider = vi.fn<EvalProviderFactory>().mockResolvedValue({
      createExtractor: vi.fn(() => extractor),
    });

    const result = await runMenuEval({
      env: { RUN_PAID_EVAL: "1", OPENAI_API_KEY: "sk-test" },
      io,
      loadProvider,
    });

    const report = vi.mocked(io.writeReport).mock.calls[0]?.[0];
    expect(loadProvider).toHaveBeenCalledOnce();
    expect(extractor.extract).toHaveBeenCalledTimes(MENU_EVAL_CASE_IDS.length - 1);
    expect(report?.cases).toHaveLength(MENU_EVAL_CASE_IDS.length);
    expect(report?.cases.find((entry) => entry.caseId === "02")).toMatchObject({
      caseId: "02",
      status: "failed",
      errorCode: "expected_read_failed",
    });
    expect(report?.cases.find((entry) => entry.caseId === "03")).toMatchObject({
      caseId: "03",
      status: "passed",
      errorCode: null,
    });
    expect(JSON.stringify(report)).not.toContain("sk-test");
    expect(JSON.stringify(report)).not.toContain("/tmp/private");
    expect(JSON.stringify(report)).not.toContain("OPENAI_API_KEY");
    expect(result.exitCode).toBe(1);
  });

  it("sanitizes top-level failures instead of writing raw error messages", async () => {
    const io = createEvalIo({
      writeReport: vi.fn(async () => {
        throw new Error("write failed secret=sk-report");
      }),
    });
    const loadProvider = vi.fn<EvalProviderFactory>().mockRejectedValue(
      new Error("secret prompt leak"),
    );

    await expect(
      runMenuEval({
        env: { RUN_PAID_EVAL: "1", OPENAI_API_KEY: "sk-test" },
        io,
        loadProvider,
      }),
    ).rejects.toMatchObject({
      code: "report_write_failed",
    });
  });
});
