"use client";

import { useEffect, useRef, useState } from "react";
import { canonicalizeOptions } from "@/features/orders/domain/order";
import type { RoomSnapshot } from "@/features/rooms/domain/room-snapshot";
import { EmptyState } from "@/ui/empty-state";
import { Tabs } from "@/ui/tabs";

interface SummaryLine {
  itemId: string;
  itemName: string;
  optionNames: string[];
  quantity: number;
  subtotalTwd: number;
}

interface ItemParticipant extends SummaryLine {
  participantId: string;
  nickname: string;
}

export interface ItemSummary extends SummaryLine {
  key: string;
  participants: ItemParticipant[];
}

export interface ParticipantSummary {
  participantId: string;
  nickname: string;
  lines: SummaryLine[];
  totalTwd: number;
}

export interface OrderSummaryView {
  byItem: ItemSummary[];
  byParticipant: ParticipantSummary[];
  grandTotalTwd: number;
}

function formatTwd(amount: number) {
  return `NT$${amount.toLocaleString("zh-TW")}`;
}

export function buildOrderSummary(snapshot: RoomSnapshot): OrderSummaryView {
  const items = new Map(
    snapshot.categories.flatMap((category) =>
      category.items.map((item) => [item.id, item] as const),
    ),
  );
  const members = new Map(snapshot.members.map((member) => [member.id, member]));
  const itemRows = new Map<string, ItemSummary>();
  const participantRows = new Map<string, ParticipantSummary>();
  const grandTotalTwd = snapshot.orderLines.reduce(
    (total, line) => total + line.quantity * line.unitPriceTwd,
    0,
  );

  for (const line of snapshot.orderLines) {
    const item = items.get(line.itemId);
    const member = members.get(line.participantId);
    if (!item || !member) throw new Error("invalid_order_summary_snapshot");

    const selected = canonicalizeOptions(line.selectedOptions);
    const optionNames = selected.map((selection) => {
      const group = item.optionGroups.find((candidate) => candidate.id === selection.groupId);
      const option = group?.options.find((candidate) => candidate.id === selection.optionId);
      if (!option) throw new Error("invalid_order_summary_snapshot");
      return option.name;
    });
    const key = `${item.id}:${selected.map((option) => `${option.groupId}:${option.optionId}`).join("|")}`;
    const subtotalTwd = line.quantity * line.unitPriceTwd;
    const summaryLine = {
      itemId: item.id,
      itemName: item.name,
      optionNames,
      quantity: line.quantity,
      subtotalTwd,
    };

    const itemRow = itemRows.get(key) ?? {
      key,
      ...summaryLine,
      quantity: 0,
      subtotalTwd: 0,
      participants: [],
    };
    itemRow.quantity += line.quantity;
    itemRow.subtotalTwd += subtotalTwd;
    itemRow.participants.push({
      participantId: member.id,
      nickname: member.nickname,
      ...summaryLine,
    });
    itemRows.set(key, itemRow);

    const participantRow = participantRows.get(member.id) ?? {
      participantId: member.id,
      nickname: member.nickname,
      lines: [],
      totalTwd: 0,
    };
    participantRow.lines.push(summaryLine);
    participantRow.totalTwd += subtotalTwd;
    participantRows.set(member.id, participantRow);
  }

  const byItem = [...itemRows.values()];
  const byParticipant = snapshot.members
    .map((member) => participantRows.get(member.id))
    .filter((participant): participant is ParticipantSummary => Boolean(participant));
  const itemTotal = byItem.reduce((total, row) => total + row.subtotalTwd, 0);
  const participantTotal = byParticipant.reduce((total, row) => total + row.totalTwd, 0);
  if (itemTotal !== grandTotalTwd || participantTotal !== grandTotalTwd) {
    throw new Error("order_summary_total_mismatch");
  }

  return { byItem, byParticipant, grandTotalTwd };
}

export function OrderSummary({
  snapshot,
  focusOnMount = false,
}: {
  snapshot: RoomSnapshot;
  focusOnMount?: boolean;
}) {
  type SummaryTab = "item" | "participant";
  const [selectedTab, setSelectedTab] = useState<SummaryTab>("item");
  const headingRef = useRef<HTMLHeadingElement>(null);
  const summary = buildOrderSummary(snapshot);
  const isEmpty = summary.byItem.length === 0;
  const tabs = [
    { value: "item", label: "依品項", tabId: "summary-tab-item", panelId: "summary-panel-item" },
    { value: "participant", label: "依參與者", tabId: "summary-tab-participant", panelId: "summary-panel-participant" },
  ] as const;

  useEffect(() => {
    if (focusOnMount) headingRef.current?.focus();
  }, [focusOnMount]);

  return (
    <section className="order-summary" aria-labelledby="order-summary-title">
      {focusOnMount ? (
        <p
          className="visually-hidden"
          role="status"
          aria-live="polite"
          aria-atomic="true"
        >
          點餐已完成，已切換到點餐結算
        </p>
      ) : null}
      <header className="order-summary-header">
        <div>
          <p className="eyebrow">點餐已結束</p>
          <h1
            id="order-summary-title"
            ref={headingRef}
            tabIndex={focusOnMount ? -1 : undefined}
          >
            點餐結算
          </h1>
        </div>
        <strong className="summary-grand-total tabular-nums">總計 {formatTwd(summary.grandTotalTwd)}</strong>
      </header>

      <Tabs label="結算方式" value={selectedTab} items={tabs} onValueChange={setSelectedTab} />

      {selectedTab === "item" ? (
        <div id="summary-panel-item" role="tabpanel" aria-labelledby="summary-tab-item">
          {!isEmpty ? (
            <ul className="summary-list">
              {summary.byItem.map((row) => (
                <li key={row.key}>
                  <div className="summary-row-heading">
                    <div>
                      <h2>{row.itemName}</h2>
                      {row.optionNames.length > 0 ? <p>{row.optionNames.join("、")}</p> : null}
                    </div>
                    <strong className="tabular-nums">
                      {row.quantity} 份 · {formatTwd(row.subtotalTwd)}
                    </strong>
                  </div>
                  <ul className="summary-attribution">
                    {row.participants.map((participant) => (
                      <li key={participant.participantId}>
                        <span className="tabular-nums">{participant.nickname} {participant.quantity} 份</span>
                        <span className="tabular-nums">{formatTwd(participant.subtotalTwd)}</span>
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState title="這個房間沒有點餐內容">
              點餐已結束，因此目前沒有需要結算的項目。
            </EmptyState>
          )}
        </div>
      ) : (
        <div id="summary-panel-participant" role="tabpanel" aria-labelledby="summary-tab-participant">
          {isEmpty ? (
            <EmptyState title="這個房間沒有點餐內容">
              點餐已結束，因此目前沒有需要結算的項目。
            </EmptyState>
          ) : (
            <ul className="summary-list">
              {summary.byParticipant.map((participant) => (
                <li key={participant.participantId}>
                  <div className="summary-row-heading">
                    <h2>{participant.nickname}</h2>
                    <strong className="tabular-nums">{formatTwd(participant.totalTwd)}</strong>
                  </div>
                  <ul className="summary-attribution">
                    {participant.lines.map((line, index) => (
                      <li key={`${line.itemId}:${line.optionNames.join("|")}:${index}`}>
                        <span className="tabular-nums">{line.itemName}{line.optionNames.length > 0 ? `（${line.optionNames.join("、")}）` : ""} × {line.quantity}</span>
                        <span className="tabular-nums">{formatTwd(line.subtotalTwd)}</span>
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
