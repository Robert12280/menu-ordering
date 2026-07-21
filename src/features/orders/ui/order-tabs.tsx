"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { MenuItem } from "@/features/menu/domain/menu-snapshot";
import type {
  OrderLineInput,
  OrderLineView,
  SelectedOption,
} from "@/features/orders/domain/order";
import type { RoomSnapshot } from "@/features/rooms/domain/room-snapshot";
import { ItemCustomizer } from "./item-customizer";
import { MenuBrowser } from "./menu-browser";

type TabId = "menu" | "everyone" | "mine";

interface RemoveLineInput {
  lineId: string;
  mutationId: string;
  expectedVersion: number;
}

interface OrderTabsProps {
  initialSnapshot: RoomSnapshot;
  saveLine: (input: OrderLineInput) => Promise<OrderLineView>;
  removeLine: (input: RemoveLineInput) => Promise<unknown>;
}

interface CustomizerTarget {
  item: MenuItem;
  line?: OrderLineView;
  origin: HTMLElement | null;
}

const tabs: { id: TabId; label: string }[] = [
  { id: "menu", label: "菜單" },
  { id: "everyone", label: "大家點了什麼" },
  { id: "mine", label: "我的點餐" },
];

function mutationId() {
  return crypto.randomUUID();
}

function lineTotal(line: OrderLineView) {
  return line.quantity * line.unitPriceTwd;
}

export function OrderTabs({ initialSnapshot, saveLine, removeLine }: OrderTabsProps) {
  const [snapshot, setSnapshot] = useState(initialSnapshot);
  const [selectedTab, setSelectedTab] = useState<TabId>("menu");
  const [customizer, setCustomizer] = useState<CustomizerTarget | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [highlighted, setHighlighted] = useState<Set<string>>(new Set());
  const timers = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());

  useEffect(() => () => timers.current.forEach(clearTimeout), []);

  const currentMember = snapshot.members.find(
    (member) => member.id === snapshot.currentParticipantId,
  );
  const itemById = useMemo(
    () =>
      new Map(
        snapshot.categories.flatMap((category) =>
          category.items.map((item) => [item.id, item] as const),
        ),
      ),
    [snapshot.categories],
  );
  const myLines = snapshot.orderLines.filter(
    (line) => line.participantId === snapshot.currentParticipantId,
  );
  const myQuantity = myLines.reduce((total, line) => total + line.quantity, 0);
  const myAmount = myLines.reduce((total, line) => total + lineTotal(line), 0);
  const roomLocked = snapshot.status !== "open";

  function markChanged(lineId: string) {
    setHighlighted((current) => new Set(current).add(lineId));
    const timer = setTimeout(() => {
      setHighlighted((current) => {
        const next = new Set(current);
        next.delete(lineId);
        return next;
      });
      timers.current.delete(timer);
    }, 1800);
    timers.current.add(timer);
  }

  async function persistLine(
    item: MenuItem,
    existing: OrderLineView | undefined,
    selection: { selectedOptions: SelectedOption[]; quantity: number },
  ) {
    setPending(true);
    setError(null);
    try {
      const line = await saveLine({
        mutationId: mutationId(),
        itemId: item.id,
        selectedOptions: selection.selectedOptions,
        quantity: selection.quantity,
        expectedVersion: existing?.version ?? null,
      });
      setSnapshot((current) => ({
        ...current,
        orderLines: current.orderLines.some((candidate) => candidate.id === line.id)
          ? current.orderLines.map((candidate) => candidate.id === line.id ? line : candidate)
          : [...current.orderLines, line],
      }));
      markChanged(line.id);
    } catch {
      setError("點餐儲存失敗，請再試一次");
      throw new Error("save_failed");
    } finally {
      setPending(false);
    }
  }

  async function removeExisting(line: OrderLineView) {
    setPending(true);
    setError(null);
    try {
      await removeLine({
        lineId: line.id,
        mutationId: mutationId(),
        expectedVersion: line.version,
      });
      setSnapshot((current) => ({
        ...current,
        orderLines: current.orderLines.filter((candidate) => candidate.id !== line.id),
      }));
    } catch {
      setError("點餐移除失敗，請再試一次");
      throw new Error("remove_failed");
    } finally {
      setPending(false);
    }
  }

  function renderLine(line: OrderLineView, editable: boolean) {
    const item = itemById.get(line.itemId);
    if (!item) return null;
    const selectedNames = line.selectedOptions.flatMap((selection) =>
      item.optionGroups.flatMap((group) =>
        group.options
          .filter((option) => option.id === selection.optionId)
          .map((option) => option.name),
      ),
    );
    return (
      <li
        key={line.id}
        className={highlighted.has(line.id) ? "order-line is-updated" : "order-line"}
        data-testid={`order-line-${line.id}`}
        data-highlighted={highlighted.has(line.id) ? "true" : "false"}
      >
        <div>
          <strong>{item.name}</strong>
          {selectedNames.length > 0 ? <p>{selectedNames.join("、")}</p> : null}
        </div>
        <span>{line.quantity} 份</span>
        <span>小計 NT${lineTotal(line).toLocaleString("zh-TW")}</span>
        {editable && !roomLocked ? (
          <div className="order-line-actions">
            <button type="button" disabled={pending} onClick={(event) => setCustomizer({ item, line, origin: event.currentTarget })}>編輯 {item.name}</button>
            <button type="button" disabled={pending} onClick={() => void removeExisting(line)}>移除 {item.name}</button>
          </div>
        ) : null}
      </li>
    );
  }

  return (
    <div className="ordering-room">
      <header className="room-header">
        <div>
          <p className="eyebrow">協作點餐</p>
          <h1>點餐房</h1>
          <p>{snapshot.members.length} 位成員</p>
        </div>
        {currentMember?.role === "host" && !roomLocked ? (
          <button type="button" className="secondary-action">結束點餐</button>
        ) : null}
      </header>

      <ul className="member-strip" aria-label="房間成員">
        {snapshot.members.map((member) => {
          const current = member.id === snapshot.currentParticipantId;
          return (
            <li key={member.id} aria-current={current ? "true" : undefined}>
              <span className={member.online ? "member-dot online" : "member-dot"} aria-hidden="true" />
              <span>{member.nickname}{current ? "（你）" : ""}</span>
            </li>
          );
        })}
      </ul>

      <div className="order-tab-list" role="tablist" aria-label="點餐檢視">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            id={`tab-${tab.id}`}
            aria-selected={selectedTab === tab.id}
            aria-controls={`panel-${tab.id}`}
            onClick={() => setSelectedTab(tab.id)}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {error ? <p role="alert" className="mutation-error">{error}</p> : null}
      {roomLocked ? <p role="status" className="locked-message">點餐已結束，目前為唯讀</p> : null}

      <section id={`panel-${selectedTab}`} role="tabpanel" aria-labelledby={`tab-${selectedTab}`} className="order-tab-panel">
        {selectedTab === "menu" ? (
          <MenuBrowser
            categories={snapshot.categories}
            orderLines={snapshot.orderLines}
            disabled={pending || roomLocked}
            onSelectItem={(item, origin) => setCustomizer({ item, origin })}
          />
        ) : null}

        {selectedTab === "everyone" ? (
          <div className="member-orders">
            {snapshot.members.map((member) => {
              const lines = snapshot.orderLines.filter((line) => line.participantId === member.id);
              return (
                <section key={member.id} aria-current={member.id === snapshot.currentParticipantId ? "true" : undefined}>
                  <h2>{member.nickname}</h2>
                  {lines.length > 0 ? <ul>{lines.map((line) => renderLine(line, false))}</ul> : <p>還沒有點餐</p>}
                </section>
              );
            })}
          </div>
        ) : null}

        {selectedTab === "mine" ? (
          myLines.length > 0 ? <ul className="my-orders">{myLines.map((line) => renderLine(line, true))}</ul> : <p className="empty-state">還沒有點餐</p>
        ) : null}
      </section>

      <div className="my-order-dock" aria-label="我的點餐總計">
        <span>我的點餐 {myQuantity} 份</span>
        <strong>NT${myAmount.toLocaleString("zh-TW")}</strong>
      </div>

      {customizer ? (
        <ItemCustomizer
          item={customizer.item}
          initialLine={customizer.line}
          originElement={customizer.origin}
          disabled={pending || roomLocked}
          onClose={() => setCustomizer(null)}
          onSubmit={(selection) => persistLine(customizer.item, customizer.line, selection)}
          onRemove={customizer.line ? () => removeExisting(customizer.line!) : undefined}
        />
      ) : null}
    </div>
  );
}
