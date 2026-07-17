import { describe, expect, it } from "vitest";
import { assertRecognizedMenu } from "../../../../shared/menu/recognition-contract";

describe("assertRecognizedMenu", () => {
  it("accepts categories, items, and priced option groups", () => {
    expect(() =>
      assertRecognizedMenu({
        schemaVersion: 1,
        categories: [
          {
            name: "飲料",
            items: [
              {
                name: "紅茶",
                description: null,
                basePriceTwd: 40,
                optionGroups: [
                  {
                    name: "大小",
                    minSelect: 1,
                    maxSelect: 1,
                    options: [{ name: "大杯", priceDeltaTwd: 10 }],
                  },
                ],
              },
            ],
          },
        ],
        warnings: [],
      }),
    ).not.toThrow();
  });

  it("rejects decimal TWD prices", () => {
    expect(() =>
      assertRecognizedMenu({
        schemaVersion: 1,
        categories: [
          {
            name: "主餐",
            items: [
              {
                name: "麵",
                description: null,
                basePriceTwd: 70.5,
                optionGroups: [],
              },
            ],
          },
        ],
        warnings: [],
      }),
    ).toThrow(/basePriceTwd/);
  });
});
