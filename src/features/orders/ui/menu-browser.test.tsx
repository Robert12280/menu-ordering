import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { MenuCategory } from "@/features/menu/domain/menu-snapshot";
import type { OrderLineView } from "@/features/orders/domain/order";
import { MenuBrowser } from "./menu-browser";

const category: MenuCategory = {
  id: "10000000-0000-4000-8000-000000000001",
  name: "招牌飲品",
  position: 0,
  items: [
    {
      id: "20000000-0000-4000-8000-000000000002",
      name: "珍珠奶茶",
      description: "固定甜度",
      basePriceTwd: 70,
      position: 0,
      optionGroups: [],
    },
  ],
};

const lines: OrderLineView[] = [
  {
    id: "30000000-0000-4000-8000-000000000003",
    participantId: "40000000-0000-4000-8000-000000000004",
    itemId: category.items[0].id,
    selectedOptions: [],
    quantity: 3,
    unitPriceTwd: 70,
    version: 1,
  },
];

afterEach(cleanup);

describe("MenuBrowser", () => {
  it("renders a complete accessible item card", () => {
    render(
      <MenuBrowser
        categories={[category]}
        orderLines={lines}
        onSelectItem={vi.fn()}
      />,
    );

    const card = screen.getByRole("button", { name: "自訂 珍珠奶茶" });
    expect(card).toHaveTextContent("固定甜度");
    expect(card).toHaveTextContent("起 NT$70");
    expect(card).toHaveTextContent("全桌已點 3 份");

    const descriptionIds = card.getAttribute("aria-describedby")?.split(" ") ?? [];
    expect(descriptionIds).toEqual([
      `menu-item-description-${category.items[0].id}`,
      `menu-item-price-${category.items[0].id}`,
      `menu-item-count-${category.items[0].id}`,
    ]);
    const descriptions = descriptionIds.map((id) => document.getElementById(id));
    expect(descriptions).toHaveLength(3);
    for (const description of descriptions) expect(description).toBeVisible();
    expect(descriptions[0]).toHaveTextContent("固定甜度");
    expect(descriptions[1]).toHaveTextContent("起 NT$70");
    expect(descriptions[2]).toHaveTextContent("全桌已點 3 份");
  });
});
