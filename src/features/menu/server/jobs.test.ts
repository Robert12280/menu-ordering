import { describe, expect, it, vi } from "vitest";
import type { RecognizedMenu } from "../../../../shared/menu/recognition-contract";
import { RecognitionProviderError } from "./openai-extractor";
const { safeLogger } = vi.hoisted(() => ({
  safeLogger: {
    info: vi.fn(),
    error: vi.fn(),
  },
}));

vi.mock("@/lib/observability/safe-logger", () => ({ safeLogger }));
import {
  createRecognitionJobProcessor,
  mergeRecognizedPages,
  type ClaimedRecognitionJob,
  type RecognitionJobStore,
  type RecognitionPageState,
} from "./jobs";

const JOB_ID = "10000000-0000-4000-8000-000000000001";
const ROOM_ID = "20000000-0000-4000-8000-000000000002";
const IMAGE_ID = "30000000-0000-4000-8000-000000000003";
const TOKEN = "40000000-0000-4000-8000-000000000004";

function menu(
  categories: RecognizedMenu["categories"],
  warnings: RecognizedMenu["warnings"] = [],
): RecognizedMenu {
  return { schemaVersion: 1, categories, warnings };
}

const singlePage = menu([
  {
    name: "主餐",
    items: [
      {
        name: "牛肉麵",
        description: null,
        basePriceTwd: 180,
        optionGroups: [],
      },
    ],
  },
]);

function claimed(attemptCount = 0): ClaimedRecognitionJob {
  return {
    jobId: JOB_ID,
    roomId: ROOM_ID,
    imageId: IMAGE_ID,
    storagePath: `${ROOM_ID}/${IMAGE_ID}`,
    processingToken: TOKEN,
    attemptCount,
  };
}

function store(overrides: Partial<RecognitionJobStore> = {}) {
  const base: RecognitionJobStore = {
    claim: vi.fn().mockResolvedValue({ outcome: "claimed", job: claimed() }),
    createSignedImageUrl: vi
      .fn()
      .mockResolvedValue("https://storage.test/menu-image?signature=test"),
    listRoomPages: vi.fn().mockResolvedValue([
      { jobId: JOB_ID, position: 0, status: "processing", rawResult: null },
    ]),
    complete: vi.fn().mockResolvedValue(true),
    fail: vi.fn().mockImplementation(async ({ retryable }) => ({
      accepted: true,
      outcome: retryable ? "retryable" : "failed",
    })),
  };
  return Object.assign(base, overrides);
}

describe("processRecognitionJob", () => {
  it("claims a queued job, signs for five minutes, extracts, and completes with its token", async () => {
    const jobStore = store();
    const extractor = { extract: vi.fn().mockResolvedValue(singlePage) };
    const processRecognitionJob = createRecognitionJobProcessor({
      store: jobStore,
      extractor,
    });

    await expect(processRecognitionJob(JOB_ID)).resolves.toEqual({
      outcome: "completed",
    });
    expect(jobStore.createSignedImageUrl).toHaveBeenCalledWith(
      `${ROOM_ID}/${IMAGE_ID}`,
      300,
    );
    expect(extractor.extract).toHaveBeenCalledWith({
      jobId: JOB_ID,
      imageUrl: "https://storage.test/menu-image?signature=test",
      languageHints: ["zh-Hant", "en"],
      pagePosition: 0,
    });
    expect(jobStore.complete).toHaveBeenCalledWith({
      jobId: JOB_ID,
      processingToken: TOKEN,
      rawResult: singlePage,
      mergedDraft: singlePage,
    });
  });

  it("increments a retryable provider failure and returns the job to queued", async () => {
    const jobStore = store();
    const extractor = {
      extract: vi.fn().mockRejectedValue(
        new RecognitionProviderError(
          "provider_unavailable",
          true,
          "temporary provider failure",
        ),
      ),
    };
    const processRecognitionJob = createRecognitionJobProcessor({
      store: jobStore,
      extractor,
    });

    await expect(processRecognitionJob(JOB_ID)).resolves.toEqual({
      outcome: "retryable",
    });
    expect(jobStore.fail).toHaveBeenCalledWith({
      jobId: JOB_ID,
      processingToken: TOKEN,
      retryable: true,
      failureReason: "provider_unavailable",
      mergedDraft: null,
    });
    expect(safeLogger.error).toHaveBeenCalledWith(
      "recognition_job_failed",
      {
        jobId: JOB_ID,
        attempt: 1,
        errorCode: "provider_unavailable",
        status: "retryable",
      },
    );
  });

  it("makes the third retryable provider failure terminal", async () => {
    const jobStore = store({
      claim: vi.fn().mockResolvedValue({
        outcome: "claimed",
        job: claimed(2),
      }),
      fail: vi.fn().mockResolvedValue({ accepted: true, outcome: "failed" }),
    });
    const extractor = {
      extract: vi.fn().mockRejectedValue(
        new RecognitionProviderError("timeout", true, "provider timeout"),
      ),
    };
    const processRecognitionJob = createRecognitionJobProcessor({
      store: jobStore,
      extractor,
    });

    await expect(processRecognitionJob(JOB_ID)).resolves.toEqual({
      outcome: "failed",
    });
    expect(jobStore.fail).toHaveBeenCalledWith(
      expect.objectContaining({
        retryable: true,
        failureReason: "timeout",
        mergedDraft: expect.any(Object),
      }),
    );
  });

  it("makes an explicitly terminal provider failure failed immediately", async () => {
    const jobStore = store({
      fail: vi.fn().mockResolvedValue({ accepted: true, outcome: "failed" }),
    });
    const extractor = {
      extract: vi.fn().mockRejectedValue(
        new RecognitionProviderError("refusal", false, "provider refusal"),
      ),
    };
    const processRecognitionJob = createRecognitionJobProcessor({
      store: jobStore,
      extractor,
    });

    await expect(processRecognitionJob(JOB_ID)).resolves.toEqual({
      outcome: "failed",
    });
    expect(jobStore.fail).toHaveBeenCalledWith(
      expect.objectContaining({
        retryable: false,
        failureReason: "refusal",
      }),
    );
  });

  it("skips a completed duplicate delivery without calling the extractor", async () => {
    const extractor = { extract: vi.fn() };
    const processRecognitionJob = createRecognitionJobProcessor({
      store: store({
        claim: vi.fn().mockResolvedValue({ outcome: "skipped" }),
      }),
      extractor,
    });

    await expect(processRecognitionJob(JOB_ID)).resolves.toEqual({
      outcome: "skipped",
    });
    expect(extractor.extract).not.toHaveBeenCalled();
  });

  it("leaves an actively leased room job retryable", async () => {
    const extractor = { extract: vi.fn() };
    const processRecognitionJob = createRecognitionJobProcessor({
      store: store({
        claim: vi.fn().mockResolvedValue({ outcome: "busy" }),
      }),
      extractor,
    });

    await expect(processRecognitionJob(JOB_ID)).resolves.toEqual({
      outcome: "retryable",
    });
    expect(extractor.extract).not.toHaveBeenCalled();
  });

  it("does not report completion when the processing token lost ownership", async () => {
    const processRecognitionJob = createRecognitionJobProcessor({
      store: store({ complete: vi.fn().mockResolvedValue(false) }),
      extractor: { extract: vi.fn().mockResolvedValue(singlePage) },
    });

    await expect(processRecognitionJob(JOB_ID)).resolves.toEqual({
      outcome: "retryable",
    });
  });

  it("persists only terminal-page and cross-page warnings with the full three-page draft", async () => {
    const priorWarning = {
      code: "missing_price" as const,
      message: "找不到招牌紅茶的價格。",
    };
    const currentWarning = {
      code: "unclear_relationship" as const,
      message: "請確認紅茶選項關係。",
    };
    const firstPage = menu([
      {
        name: "飲料",
        items: [
          {
            name: "招牌紅茶",
            description: null,
            basePriceTwd: 0,
            optionGroups: [],
          },
        ],
      },
    ], [priorWarning]);
    const secondPage = menu([
      {
        name: "飲料",
        items: [
          {
            name: "紅茶",
            description: null,
            basePriceTwd: 40,
            optionGroups: [],
          },
        ],
      },
    ]);
    const currentPage = menu([
      {
        name: "飲料",
        items: [
          {
            name: "紅茶",
            description: null,
            basePriceTwd: 60,
            optionGroups: [],
          },
        ],
      },
    ], [currentWarning]);
    const pages: RecognitionPageState[] = [
      {
        jobId: "50000000-0000-4000-8000-000000000005",
        position: 0,
        status: "completed",
        rawResult: firstPage,
      },
      {
        jobId: "60000000-0000-4000-8000-000000000006",
        position: 1,
        status: "completed",
        rawResult: secondPage,
      },
      { jobId: JOB_ID, position: 2, status: "processing", rawResult: null },
    ];
    const jobStore = store({
      listRoomPages: vi.fn().mockResolvedValue(pages),
    });
    const processRecognitionJob = createRecognitionJobProcessor({
      store: jobStore,
      extractor: { extract: vi.fn().mockResolvedValue(currentPage) },
    });

    await processRecognitionJob(JOB_ID);

    const mergedDraft = vi.mocked(jobStore.complete).mock.calls[0][0]
      .mergedDraft;
    expect(
      mergedDraft?.categories.flatMap((category) =>
        category.items.map((item) => item.name),
      ),
    ).toEqual(["招牌紅茶", "紅茶", "紅茶"]);
    expect(mergedDraft?.warnings).toEqual([
      currentWarning,
      {
        code: "possible_duplicate",
        message: "同名品項「紅茶」的價格或選項不同，請確認是否為重複品項。",
      },
    ]);
    expect(mergedDraft?.warnings).not.toContainEqual(priorWarning);
    expect(jobStore.complete).toHaveBeenCalledWith(
      expect.objectContaining({ rawResult: currentPage }),
    );
  });
});

describe("mergeRecognizedPages", () => {
  it("merges normalized category names and collapses exact duplicate items", () => {
    const optionGroups = [
      {
        name: "尺寸",
        minSelect: 1,
        maxSelect: 1,
        options: [
          { name: "小", priceDeltaTwd: 0 },
          { name: "大", priceDeltaTwd: 20 },
        ],
      },
    ];
    const first = menu([
      {
        name: " 飲 料 ",
        items: [
          {
            name: "紅茶",
            description: null,
            basePriceTwd: 40,
            optionGroups,
          },
        ],
      },
    ]);
    const second = menu([
      {
        name: "飲 料",
        items: [
          {
            name: "紅茶",
            description: null,
            basePriceTwd: 40,
            optionGroups,
          },
        ],
      },
    ]);

    const merged = mergeRecognizedPages([first, second]);

    expect(merged.categories).toHaveLength(1);
    expect(merged.categories[0].items).toHaveLength(1);
  });

  it("keeps same-name items with different prices or options and warns host review", () => {
    const merged = mergeRecognizedPages([
      menu([
        {
          name: "飲料",
          items: [
            {
              name: "紅茶",
              description: null,
              basePriceTwd: 40,
              optionGroups: [],
            },
          ],
        },
      ]),
      menu([
        {
          name: "飲料",
          items: [
            {
              name: "紅茶",
              description: null,
              basePriceTwd: 60,
              optionGroups: [
                {
                  name: "甜度",
                  minSelect: 1,
                  maxSelect: 1,
                  options: [{ name: "正常", priceDeltaTwd: 0 }],
                },
              ],
            },
          ],
        },
      ]),
    ]);

    expect(merged.categories[0].items).toHaveLength(2);
    expect(merged.warnings).toContainEqual({
      code: "possible_duplicate",
      message: "同名品項「紅茶」的價格或選項不同，請確認是否為重複品項。",
    });
  });
});
