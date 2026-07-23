import { describe, expect, it } from "vitest";
import type { RecognizedMenu } from "../../shared/menu/recognition-contract";
import {
  computeCaseMetrics,
  evaluateThresholds,
  normalizeName,
  normalizeTwd,
  percentile90,
} from "./menu-eval-metrics";

function createMenu(
  items: Array<{
    category: string;
    name: string;
    price: string | number;
    description?: string | null;
    optionGroups?: Array<{
      name: string;
      minSelect: number;
      maxSelect: number;
      options: Array<{ name: string; priceDeltaTwd: string | number }>;
    }>;
  }>,
): RecognizedMenu {
  const categories = new Map<
    string,
    Array<{
      name: string;
      description: string | null;
      basePriceTwd: number;
      optionGroups: Array<{
        name: string;
        minSelect: number;
        maxSelect: number;
        options: Array<{ name: string; priceDeltaTwd: number }>;
      }>;
    }>
  >();

  for (const item of items) {
    const categoryItems = categories.get(item.category) ?? [];
    categoryItems.push({
      name: item.name,
      description: item.description ?? null,
      basePriceTwd: Number(item.price),
      optionGroups: (item.optionGroups ?? []).map((group) => ({
        name: group.name,
        minSelect: group.minSelect,
        maxSelect: group.maxSelect,
        options: group.options.map((option) => ({
          name: option.name,
          priceDeltaTwd: Number(option.priceDeltaTwd),
        })),
      })),
    });
    categories.set(item.category, categoryItems);
  }

  return {
    schemaVersion: 1,
    categories: Array.from(categories.entries()).map(([name, categoryItems]) => ({
      name,
      items: categoryItems,
    })),
    warnings: [],
  };
}

describe("normalizeName", () => {
  it("applies NFKC normalization", () => {
    expect(normalizeName("Ａ套餐")).toBe("A套餐");
  });

  it("collapses repeated whitespace after trimming", () => {
    expect(normalizeName("  炸雞   拼盤\t\n  ")).toBe("炸雞 拼盤");
  });
});

describe("normalizeTwd", () => {
  it("accepts TWD markers and ASCII/full-width thousand separators", () => {
    expect(normalizeTwd("NT$ 1,280")).toBe(1280);
    expect(normalizeTwd("1，280元")).toBe(1280);
  });

  it("rejects invalid TWD text", () => {
    expect(() => normalizeTwd("免費")).toThrow("Invalid TWD value: 免費");
  });
});

describe("percentile90", () => {
  it("uses nearest-rank p90 for boundary inputs", () => {
    expect(percentile90([9])).toBe(9);
    expect(percentile90([10, 20])).toBe(20);
    expect(percentile90([10, 20, 30, 40, 50, 60, 70, 80, 90, 100])).toBe(90);
  });

  it("rejects empty input", () => {
    expect(() => percentile90([])).toThrow(
      "At least one duration is required",
    );
  });
});

describe("computeCaseMetrics", () => {
  it("matches name/price pairs deterministically across categories", () => {
    const expected = createMenu([
      { category: "主餐", name: "牛肉麵", price: 180 },
      { category: "飲料", name: "紅茶", price: 35 },
    ]);
    const predicted = createMenu([
      { category: "熱飲", name: "紅茶", price: 35 },
      { category: "招牌", name: "牛肉麵", price: 180 },
    ]);

    expect(computeCaseMetrics("01", expected, predicted, 1200)).toMatchObject({
      namePriceAccuracy: 1,
      optionRelationAccuracy: 1,
      manualRebuild: {
        passes: true,
        newItemCount: 0,
        editCount: 2,
      },
    });
  });

  it("does not double-count duplicate name/price pairs", () => {
    const expected = createMenu([
      { category: "主餐", name: "雞腿飯", price: 120 },
      { category: "主餐", name: "雞腿飯", price: 120 },
    ]);
    const predicted = createMenu([
      { category: "便當", name: "雞腿飯", price: 120 },
    ]);

    expect(computeCaseMetrics("02", expected, predicted, 900)).toMatchObject({
      namePriceAccuracy: 0.5,
      optionRelationAccuracy: 0.5,
      manualRebuild: {
        passes: false,
        newItemCount: 1,
      },
    });
  });

  it("compares option-group membership, bounds, option names, and price deltas", () => {
    const expected = createMenu([
      {
        category: "飲料",
        name: "奶茶",
        price: 60,
        optionGroups: [
          {
            name: "甜度",
            minSelect: 1,
            maxSelect: 1,
            options: [
              { name: "半糖", priceDeltaTwd: 0 },
              { name: "全糖", priceDeltaTwd: 0 },
            ],
          },
          {
            name: "加料",
            minSelect: 0,
            maxSelect: 2,
            options: [{ name: "珍珠", priceDeltaTwd: 10 }],
          },
        ],
      },
    ]);
    const predicted = createMenu([
      {
        category: "飲料",
        name: "奶茶",
        price: 60,
        optionGroups: [
          {
            name: "甜度",
            minSelect: 1,
            maxSelect: 1,
            options: [
              { name: "半糖", priceDeltaTwd: 0 },
              { name: "全糖", priceDeltaTwd: 5 },
            ],
          },
        ],
      },
    ]);

    expect(computeCaseMetrics("03", expected, predicted, 700)).toMatchObject({
      namePriceAccuracy: 1,
      optionRelationAccuracy: 0,
      manualRebuild: {
        passes: true,
        newItemCount: 0,
        editCount: 4,
      },
    });
  });

  it("counts missing and extra items and options in manual rebuild detail", () => {
    const expected = createMenu([
      {
        category: "甜點",
        name: "布丁",
        price: 50,
        optionGroups: [
          {
            name: "配料",
            minSelect: 0,
            maxSelect: 1,
            options: [{ name: "鮮奶油", priceDeltaTwd: 10 }],
          },
        ],
      },
    ]);
    const predicted = createMenu([
      {
        category: "甜點",
        name: "布丁",
        price: 55,
        optionGroups: [
          {
            name: "配料",
            minSelect: 0,
            maxSelect: 1,
            options: [
              { name: "鮮奶油", priceDeltaTwd: 10 },
              { name: "焦糖", priceDeltaTwd: 5 },
            ],
          },
        ],
      },
      { category: "甜點", name: "奶酪", price: 45 },
    ]);

    expect(computeCaseMetrics("04", expected, predicted, 650)).toMatchObject({
      namePriceAccuracy: 0,
      optionRelationAccuracy: 0,
      manualRebuild: {
        passes: true,
        newItemCount: 0,
        editCount: 4,
        extraItemCount: 1,
      },
    });
  });

  it("counts each unmatched predicted item as at least one deletion edit", () => {
    const expected = createMenu([
      { category: "主餐", name: "牛肉麵", price: 180 },
    ]);
    const predicted = createMenu([
      { category: "主餐", name: "牛肉麵", price: 180 },
      { category: "主餐", name: "酸辣湯", price: 45 },
      { category: "飲料", name: "紅茶", price: 35 },
    ]);

    expect(computeCaseMetrics("04b", expected, predicted, 650)).toMatchObject({
      manualRebuild: {
        passes: true,
        newItemCount: 0,
        extraItemCount: 2,
        editCount: 2,
      },
    });
  });

  it("fails manual rebuild when more than five field edits are required", () => {
    const expected = createMenu([
      {
        category: "套餐",
        name: "雙人套餐",
        price: 399,
        description: "附飲料",
        optionGroups: [
          {
            name: "主食",
            minSelect: 2,
            maxSelect: 2,
            options: [
              { name: "牛肉", priceDeltaTwd: 0 },
              { name: "雞肉", priceDeltaTwd: 20 },
            ],
          },
        ],
      },
    ]);
    const predicted = createMenu([
      {
        category: "單點",
        name: "雙人 套餐",
        price: 459,
        description: null,
        optionGroups: [
          {
            name: "主餐",
            minSelect: 1,
            maxSelect: 1,
            options: [{ name: "牛肉", priceDeltaTwd: 10 }],
          },
        ],
      },
    ]);

    expect(computeCaseMetrics("05", expected, predicted, 500)).toMatchObject({
      manualRebuild: {
        passes: false,
        newItemCount: 0,
        editCount: 8,
      },
    });
  });
});

describe("evaluateThresholds", () => {
  it("reports the exact case ids that fail each threshold", () => {
    const report = evaluateThresholds([
      {
        caseId: "01",
        namePriceAccuracy: 1,
        optionRelationAccuracy: 1,
        durationMs: 12_000,
        groupDurationMs: 25_000,
        matchedNamePriceCount: 3,
        totalExpectedItems: 3,
        manualRebuild: { passes: true, newItemCount: 0, extraItemCount: 0, editCount: 2 },
      },
      {
        caseId: "02",
        namePriceAccuracy: 0.5,
        optionRelationAccuracy: 0.5,
        durationMs: 13_000,
        groupDurationMs: 35_000,
        matchedNamePriceCount: 1,
        totalExpectedItems: 2,
        manualRebuild: { passes: false, newItemCount: 1, extraItemCount: 0, editCount: 0 },
      },
      {
        caseId: "03",
        namePriceAccuracy: 1,
        optionRelationAccuracy: 1,
        durationMs: 11_000,
        groupDurationMs: 35_000,
        matchedNamePriceCount: 1,
        totalExpectedItems: 1,
        manualRebuild: { passes: false, newItemCount: 0, extraItemCount: 1, editCount: 6 },
      },
    ]);

    expect(report).toMatchObject({
      namePriceAccuracy: 5 / 6,
      manualRebuildRate: 1 / 3,
      p90DurationMs: 35_000,
      failures: {
        namePriceAccuracyCaseIds: ["02"],
        manualRebuildCaseIds: ["02", "03"],
        p90DurationCaseIds: ["02", "03"],
      },
    });
  });

  it("fails the manual rebuild threshold when only extra-item deletions push edits over five", () => {
    const report = evaluateThresholds([
      {
        caseId: "01",
        namePriceAccuracy: 1,
        optionRelationAccuracy: 1,
        durationMs: 10_000,
        groupDurationMs: 10_000,
        matchedNamePriceCount: 1,
        totalExpectedItems: 1,
        manualRebuild: {
          passes: false,
          newItemCount: 0,
          extraItemCount: 6,
          editCount: 6,
        },
      },
    ]);

    expect(report.manualRebuildRate).toBe(0);
    expect(report.failures.manualRebuildCaseIds).toEqual(["01"]);
  });
});
