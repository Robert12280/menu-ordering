"use client";

import type { MouseEvent } from "react";
import type {
  MenuCategory,
  MenuItem,
} from "@/features/menu/domain/menu-snapshot";
import type { OrderLineView } from "@/features/orders/domain/order";

interface MenuBrowserProps {
  categories: MenuCategory[];
  orderLines: OrderLineView[];
  disabled?: boolean;
  onSelectItem: (item: MenuItem, origin: HTMLButtonElement) => void;
}

function startingPrice(item: MenuItem) {
  return item.basePriceTwd + item.optionGroups.reduce((total, group) => {
    const cheapestRequired = [...group.options]
      .sort((left, right) => left.priceDeltaTwd - right.priceDeltaTwd)
      .slice(0, group.minSelect);
    return total + cheapestRequired.reduce(
      (groupTotal, option) => groupTotal + option.priceDeltaTwd,
      0,
    );
  }, 0);
}

export function MenuBrowser({
  categories,
  orderLines,
  disabled = false,
  onSelectItem,
}: MenuBrowserProps) {
  function selectItem(event: MouseEvent<HTMLButtonElement>, item: MenuItem) {
    onSelectItem(item, event.currentTarget);
  }

  if (categories.length === 0) {
    return <p className="empty-state">菜單目前沒有品項</p>;
  }

  return (
    <div className="menu-browser">
      <nav className="category-nav" aria-label="菜單分類">
        {categories.map((category) => (
          <a key={category.id} href={`#category-${category.id}`}>{category.name}</a>
        ))}
      </nav>
      <div className="menu-category-list">
        {categories.map((category) => (
          <section key={category.id} id={`category-${category.id}`} className="menu-category">
            <h2>{category.name}</h2>
            {category.items.length === 0 ? (
              <p className="empty-category">此分類尚無品項</p>
            ) : (
              <div className="menu-item-grid">
                {category.items.map((item) => {
                  const roomQuantity = orderLines
                    .filter((line) => line.itemId === item.id)
                    .reduce((total, line) => total + line.quantity, 0);
                  const descriptionId = `menu-item-description-${item.id}`;
                  const priceId = `menu-item-price-${item.id}`;
                  const countId = `menu-item-count-${item.id}`;
                  const describedBy = [
                    item.description ? descriptionId : null,
                    priceId,
                    countId,
                  ].filter(Boolean).join(" ");
                  return (
                    <button
                      key={item.id}
                      type="button"
                      className="menu-item-card"
                      aria-label={`自訂 ${item.name}`}
                      aria-describedby={describedBy}
                      disabled={disabled}
                      onClick={(event) => selectItem(event, item)}
                    >
                      <span className="menu-item-title">{item.name}</span>
                      {item.description ? <span id={descriptionId} className="menu-item-description">{item.description}</span> : null}
                      <span className="menu-item-meta">
                        <strong id={priceId}>起 NT${startingPrice(item).toLocaleString("zh-TW")}</strong>
                        <span id={countId} className="menu-item-count" aria-label={roomQuantity > 0 ? `全桌已點 ${roomQuantity} 份` : "全桌尚未點餐"}>
                          <span aria-hidden="true">◉</span>
                          {roomQuantity > 0 ? `全桌已點 ${roomQuantity} 份` : "全桌尚未點餐"}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </section>
        ))}
      </div>
    </div>
  );
}
