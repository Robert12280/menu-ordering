"use client";

import { useRef, type KeyboardEvent } from "react";

interface TabItemBase<T extends string> {
  value: T;
  label: string;
}

type TabPanelRelationship =
  | { tabId: string; panelId: string }
  | { tabId?: never; panelId?: never };

export type TabItem<T extends string> =
  TabItemBase<T> & TabPanelRelationship;

export interface TabsProps<T extends string> {
  label: string;
  value: T;
  items: readonly TabItem<T>[];
  onValueChange: (value: T) => void;
}

export function Tabs<T extends string>({ label, value, items, onValueChange }: TabsProps<T>) {
  const refs = useRef<Record<string, HTMLButtonElement | null>>({});

  function move(event: KeyboardEvent<HTMLButtonElement>, current: T) {
    const index = items.findIndex((item) => item.value === current);
    const direction = event.key === "ArrowRight" || event.key === "ArrowDown" ? 1
      : event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 0;
    if (!direction && event.key !== "Home" && event.key !== "End") return;
    event.preventDefault();
    const nextIndex = event.key === "Home" ? 0
      : event.key === "End" ? items.length - 1
      : (index + direction + items.length) % items.length;
    const next = items[nextIndex];
    if (!next) return;
    onValueChange(next.value);
    refs.current[next.value]?.focus();
  }

  return (
    <div className="tabs" role="tablist" aria-label={label}>
      {items.map((item) => {
        const selected = item.value === value;
        return (
          <button
            key={item.value}
            ref={(element) => { refs.current[item.value] = element; }}
            type="button"
            role="tab"
            id={item.tabId}
            aria-controls={item.panelId}
            aria-selected={selected}
            tabIndex={selected ? 0 : -1}
            className="tab"
            onClick={() => onValueChange(item.value)}
            onKeyDown={(event) => move(event, item.value)}
          >
            {item.label}
          </button>
        );
      })}
    </div>
  );
}
