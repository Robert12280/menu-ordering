import { describe, expect, it } from "vitest";
import {
  validateMenuDraft,
  type MenuDraft,
} from "./menu-draft";

const IDS = {
  category: "10000000-0000-4000-8000-000000000001",
  item: "20000000-0000-4000-8000-000000000002",
  group: "30000000-0000-4000-8000-000000000003",
  option: "40000000-0000-4000-8000-000000000004",
  job: "50000000-0000-4000-8000-000000000005",
};

function draft(overrides: Partial<MenuDraft> = {}): MenuDraft {
  return {
    version: 4,
    categories: [
      {
        id: IDS.category,
        name: "飲料",
        items: [
          {
            id: IDS.item,
            name: "白開水",
            description: null,
            basePriceTwd: 0,
            optionGroups: [
              {
                id: IDS.group,
                name: "杯型",
                minSelect: 1,
                maxSelect: 1,
                options: [
                  {
                    id: IDS.option,
                    name: "一般杯",
                    priceDeltaTwd: 0,
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
    warnings: [],
    ...overrides,
  };
}

describe("validateMenuDraft", () => {
  it("accepts an explicitly free menu when no recognition warning exists", () => {
    expect(validateMenuDraft(draft())).toEqual([]);
  });

  it("reports blank category, item, option-group, and option names in stable order", () => {
    const candidate = draft();
    candidate.categories[0].name = " \t";
    candidate.categories[0].items[0].name = "";
    candidate.categories[0].items[0].optionGroups[0].name = "  ";
    candidate.categories[0].items[0].optionGroups[0].options[0].name = "\n";

    expect(validateMenuDraft(candidate)).toMatchObject([
      { code: "blank_name", path: "categories[0].name" },
      { code: "blank_name", path: "categories[0].items[0].name" },
      {
        code: "blank_name",
        path: "categories[0].items[0].optionGroups[0].name",
      },
      {
        code: "blank_name",
        path: "categories[0].items[0].optionGroups[0].options[0].name",
      },
    ]);
  });

  it.each([[-1], [10.5], [Number.NaN]])(
    "rejects a non-integer or negative item price (%s)",
    (price) => {
      const candidate = draft();
      candidate.categories[0].items[0].basePriceTwd = price;

      expect(validateMenuDraft(candidate)).toContainEqual(
        expect.objectContaining({
          code: "missing_price",
          path: "categories[0].items[0].basePriceTwd",
        }),
      );
    },
  );

  it("rejects an empty price without treating it as an explicit zero", () => {
    const candidate = draft();
    candidate.categories[0].items[0].basePriceTwd = null;

    expect(validateMenuDraft(candidate)).toContainEqual(
      expect.objectContaining({
        code: "missing_price",
        path: "categories[0].items[0].basePriceTwd",
      }),
    );
  });

  it("rejects a non-integer or negative option price delta", () => {
    const candidate = draft();
    candidate.categories[0].items[0].optionGroups[0].options[0].priceDeltaTwd =
      -1;

    expect(validateMenuDraft(candidate)).toContainEqual(
      expect.objectContaining({
        code: "missing_price",
        path:
          "categories[0].items[0].optionGroups[0].options[0].priceDeltaTwd",
      }),
    );
  });

  it("reports min > max and max > option count", () => {
    const candidate = draft();
    const group = candidate.categories[0].items[0].optionGroups[0];
    group.minSelect = 2;
    group.maxSelect = 3;

    expect(validateMenuDraft(candidate)).toContainEqual(
      expect.objectContaining({
        code: "invalid_option_bounds",
        path: "categories[0].items[0].optionGroups[0]",
      }),
    );
  });

  it("reports every option group with no options", () => {
    const candidate = draft();
    candidate.categories[0].items[0].optionGroups[0].minSelect = 0;
    candidate.categories[0].items[0].optionGroups[0].options = [];

    expect(validateMenuDraft(candidate)).toContainEqual(
      expect.objectContaining({
        code: "empty_required_group",
        path: "categories[0].items[0].optionGroups[0].options",
      }),
    );
  });

  it("reports normalized duplicate item names within one category", () => {
    const candidate = draft();
    candidate.categories[0].items.push({
      ...candidate.categories[0].items[0],
      id: "60000000-0000-4000-8000-000000000006",
      name: "  白開水  ",
      optionGroups: [],
    });

    expect(validateMenuDraft(candidate)).toContainEqual(
      expect.objectContaining({
        code: "possible_duplicate",
        path: "categories[0].items[1].name",
      }),
    );
  });

  it("surfaces each unresolved recognition warning and ignores resolved ones", () => {
    const candidate = draft({
      warnings: [
        {
          jobId: IDS.job,
          index: 0,
          code: "missing_price",
          message: "找不到價格",
          resolved: false,
        },
        {
          jobId: IDS.job,
          index: 1,
          code: "unclear_relationship",
          message: "無法確認選項歸屬",
          resolved: false,
        },
        {
          jobId: IDS.job,
          index: 2,
          code: "possible_duplicate",
          message: "同名品項",
          resolved: false,
        },
        {
          jobId: IDS.job,
          index: 3,
          code: "missing_price",
          message: "已確認為免費",
          resolved: true,
        },
      ],
    });

    expect(validateMenuDraft(candidate).slice(-3)).toEqual([
      {
        code: "missing_price",
        path: `warnings[${IDS.job}:0]`,
        message: "找不到價格",
      },
      {
        code: "unclear_relationship",
        path: `warnings[${IDS.job}:1]`,
        message: "無法確認選項歸屬",
      },
      {
        code: "possible_duplicate",
        path: `warnings[${IDS.job}:2]`,
        message: "同名品項",
      },
    ]);
  });
});
