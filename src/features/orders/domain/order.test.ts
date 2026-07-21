import { describe, expect, it } from "vitest";
import type { MenuItem } from "@/features/menu/domain/menu-snapshot";
import {
  calculateUnitPrice,
  canonicalizeOptions,
  findMatchingOrderLine,
  optionSignature,
  preflightOrderLine,
  type OrderLineView,
} from "./order";

const ITEM_ID = "40000000-0000-4000-8000-000000000004";
const REQUIRED_GROUP_ID = "50000000-0000-4000-8000-000000000005";
const OPTIONAL_ONE_GROUP_ID = "60000000-0000-4000-8000-000000000006";
const OPTIONAL_MANY_GROUP_ID = "70000000-0000-4000-8000-000000000007";
const REQUIRED_OPTION_ID = "80000000-0000-4000-8000-000000000008";
const OPTIONAL_ONE_OPTION_ID = "90000000-0000-4000-8000-000000000009";
const OPTIONAL_MANY_A_ID = "a0000000-0000-4000-8000-00000000000a";
const OPTIONAL_MANY_B_ID = "b0000000-0000-4000-8000-00000000000b";

const item: MenuItem = {
  id: ITEM_ID,
  name: "奶茶",
  description: null,
  basePriceTwd: 50,
  position: 0,
  optionGroups: [
    {
      id: REQUIRED_GROUP_ID,
      name: "甜度",
      minSelect: 1,
      maxSelect: 1,
      position: 0,
      options: [{ id: REQUIRED_OPTION_ID, name: "半糖", priceDeltaTwd: 0, position: 0 }],
    },
    {
      id: OPTIONAL_ONE_GROUP_ID,
      name: "加料",
      minSelect: 0,
      maxSelect: 1,
      position: 1,
      options: [{ id: OPTIONAL_ONE_OPTION_ID, name: "珍珠", priceDeltaTwd: 10, position: 0 }],
    },
    {
      id: OPTIONAL_MANY_GROUP_ID,
      name: "配料",
      minSelect: 0,
      maxSelect: 2,
      position: 2,
      options: [
        { id: OPTIONAL_MANY_A_ID, name: "椰果", priceDeltaTwd: 5, position: 0 },
        { id: OPTIONAL_MANY_B_ID, name: "仙草", priceDeltaTwd: 7, position: 1 },
      ],
    },
  ],
};

const requiredSelection = [{ groupId: REQUIRED_GROUP_ID, optionId: REQUIRED_OPTION_ID }];

function line(selectedOptions = requiredSelection): OrderLineView {
  return {
    id: "c0000000-0000-4000-8000-00000000000c",
    participantId: "d0000000-0000-4000-8000-00000000000d",
    itemId: ITEM_ID,
    selectedOptions,
    quantity: 1,
    unitPriceTwd: 50,
    version: 1,
  };
}

describe("preflightOrderLine", () => {
  it("reports a required single-choice group left unselected", () => {
    expect(preflightOrderLine(item, [], 1)).toEqual([
      { code: "selection_count", groupId: REQUIRED_GROUP_ID },
    ]);
  });

  it("allows an optional single-choice group to be unselected", () => {
    expect(preflightOrderLine(item, requiredSelection, 1)).toEqual([]);
  });

  it("allows an optional multiple-choice group within its bound", () => {
    expect(
      preflightOrderLine(
        item,
        [
          ...requiredSelection,
          { groupId: OPTIONAL_MANY_GROUP_ID, optionId: OPTIONAL_MANY_A_ID },
          { groupId: OPTIONAL_MANY_GROUP_ID, optionId: OPTIONAL_MANY_B_ID },
        ],
        1,
      ),
    ).toEqual([]);
  });

  it("reports an unknown option", () => {
    expect(
      preflightOrderLine(
        item,
        [{ groupId: REQUIRED_GROUP_ID, optionId: "unknown-option" }],
        1,
      ),
    ).toContainEqual({ code: "unknown_option", optionId: "unknown-option" });
  });

  it("reports an option group from another item", () => {
    expect(
      preflightOrderLine(
        item,
        [
          ...requiredSelection,
          { groupId: "another-item-group", optionId: "another-item-option" },
        ],
        1,
      ),
    ).toContainEqual({ code: "option_from_another_item", groupId: "another-item-group" });
  });

  it("reports duplicate options", () => {
    expect(
      preflightOrderLine(item, [...requiredSelection, ...requiredSelection], 1),
    ).toContainEqual({ code: "duplicate_option", optionId: REQUIRED_OPTION_ID });
  });

  it.each([0, 100])("reports invalid quantity %i", (quantity) => {
    expect(preflightOrderLine(item, requiredSelection, quantity)).toContainEqual({
      code: "invalid_quantity",
    });
  });
});

describe("local order helpers", () => {
  it("canonicalizes and signs selections independently of client input order", async () => {
    const reversed = [
      { groupId: OPTIONAL_MANY_GROUP_ID, optionId: OPTIONAL_MANY_B_ID },
      ...requiredSelection,
      { groupId: OPTIONAL_ONE_GROUP_ID, optionId: OPTIONAL_ONE_OPTION_ID },
    ];
    const ordered = canonicalizeOptions([...reversed].reverse());

    expect(ordered).toEqual([...reversed].sort((a, b) => a.groupId.localeCompare(b.groupId)));
    await expect(optionSignature(reversed)).resolves.toBe(await optionSignature(ordered));
  });

  it("uses option id as the secondary canonical sort within one group", async () => {
    const reversed = [
      { groupId: OPTIONAL_MANY_GROUP_ID, optionId: OPTIONAL_MANY_B_ID },
      { groupId: OPTIONAL_MANY_GROUP_ID, optionId: OPTIONAL_MANY_A_ID },
    ];
    const ordered = [...reversed].reverse();

    expect(canonicalizeOptions(reversed)).toEqual(ordered);
    await expect(optionSignature(reversed)).resolves.toBe(await optionSignature(ordered));
  });

  it("calculates the local base-plus-delta estimate", () => {
    expect(
      calculateUnitPrice(item, [
        ...requiredSelection,
        { groupId: OPTIONAL_ONE_GROUP_ID, optionId: OPTIONAL_ONE_OPTION_ID },
        { groupId: OPTIONAL_MANY_GROUP_ID, optionId: OPTIONAL_MANY_A_ID },
      ]),
    ).toBe(65);
  });

  it("finds the existing line for the same canonical option signature", () => {
    const existing = line([
      { groupId: OPTIONAL_ONE_GROUP_ID, optionId: OPTIONAL_ONE_OPTION_ID },
      ...requiredSelection,
    ]);

    expect(
      findMatchingOrderLine(
        [existing],
        ITEM_ID,
        [...requiredSelection, { groupId: OPTIONAL_ONE_GROUP_ID, optionId: OPTIONAL_ONE_OPTION_ID }],
      ),
    ).toBe(existing);
  });
});
