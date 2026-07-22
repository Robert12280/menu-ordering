"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import type { MenuItem } from "@/features/menu/domain/menu-snapshot";
import {
  type OrderLineInput,
  type OrderLineView,
  type SelectedOption,
} from "@/features/orders/domain/order";
import { OrderOutbox } from "@/features/realtime/browser/order-outbox";
import {
  connectRoomChannel,
  type RoomSyncStatus,
} from "@/features/realtime/browser/room-channel";
import type { RoomSnapshot } from "@/features/rooms/domain/room-snapshot";
import { RoomNotices } from "@/features/rooms/ui/room-notices";
import { ItemCustomizer } from "./item-customizer";
import { MenuBrowser } from "./menu-browser";
import { OrderSummary } from "./order-summary";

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
  lockRoom?: (expectedVersion: number) => Promise<RoomSnapshot>;
  markNoticeRead?: (noticeId: string) => Promise<unknown>;
  enableRealtime?: boolean;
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

export function OrderTabs({
  initialSnapshot,
  saveLine,
  removeLine,
  lockRoom,
  markNoticeRead,
  enableRealtime = false,
}: OrderTabsProps) {
  const [snapshot, setSnapshot] = useState(initialSnapshot);
  const [finalSnapshot, setFinalSnapshot] = useState<RoomSnapshot | null>(null);
  const [selectedTab, setSelectedTab] = useState<TabId>("menu");
  const [customizer, setCustomizer] = useState<CustomizerTarget | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lockDialogOpen, setLockDialogOpen] = useState(false);
  const [lockPending, setLockPending] = useState(false);
  const [lockError, setLockError] = useState<string | null>(null);
  const [highlighted, setHighlighted] = useState<Set<string>>(new Set());
  const [syncStatus, setSyncStatus] = useState<RoomSyncStatus | null>(
    enableRealtime ? "syncing" : null,
  );
  const timers = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());
  const snapshotRef = useRef(snapshot);
  const outboxRef = useRef<OrderOutbox | null>(null);
  const tabRefs = useRef<Record<TabId, HTMLButtonElement | null>>({
    menu: null,
    everyone: null,
    mine: null,
  });

  useEffect(() => {
    snapshotRef.current = snapshot;
  }, [snapshot]);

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
  const readOnly = snapshot.status !== "open" || syncStatus === "locked";

  async function confirmLock() {
    if (!lockRoom || lockPending || readOnly) return;
    setLockPending(true);
    setLockError(null);
    try {
      const lockedSnapshot = await lockRoom(snapshot.version);
      setLockDialogOpen(false);
      setFinalSnapshot(lockedSnapshot);
      window.history.replaceState(
        window.history.state,
        "",
        `/rooms/${lockedSnapshot.roomId}/summary`,
      );
    } catch {
      setLockError("無法結束點餐，請重新整理後再試");
    } finally {
      setLockPending(false);
    }
  }

  const markChanged = useCallback((lineId: string) => {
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
  }, []);

  const applySnapshot = useCallback(
    (nextSnapshot: RoomSnapshot) => {
      const previousLines = new Map(
        snapshotRef.current.orderLines.map((line) => [line.id, line]),
      );
      const changedLineIds = nextSnapshot.orderLines
        .filter((line) => previousLines.get(line.id)?.version !== line.version)
        .map((line) => line.id);
      snapshotRef.current = nextSnapshot;
      setSnapshot(nextSnapshot);
      changedLineIds.forEach(markChanged);
    },
    [markChanged],
  );

  useEffect(() => {
    if (!enableRealtime) return;

    let disposed = false;
    let disconnect: (() => Promise<void>) | undefined;
    let startInFlight: Promise<void> | undefined;
    let connectionAbort: AbortController | undefined;
    const outbox = new OrderOutbox({
      roomId: initialSnapshot.roomId,
      participantId: initialSnapshot.currentParticipantId,
    });
    outboxRef.current = outbox;

    const loadSnapshot = async (signal?: AbortSignal) => {
      const response = await fetch(
        `/api/rooms/${initialSnapshot.roomId}/snapshot`,
        { headers: { Accept: "application/json" }, signal },
      );
      if (!response.ok) throw new Error(`snapshot_failed:${response.status}`);
      return (await response.json()) as RoomSnapshot;
    };

    const connect = async () => {
      if (disconnect) {
        await disconnect();
        disconnect = undefined;
      }
      connectionAbort?.abort();
      if (disposed) return;
      const abort = new AbortController();
      connectionAbort = abort;
      try {
        const nextDisconnect = await connectRoomChannel({
          roomId: initialSnapshot.roomId,
          participantId: initialSnapshot.currentParticipantId,
          loadSnapshot,
          replay: (latestSnapshot, signal) => outbox.replay(latestSnapshot, signal),
          onSnapshot: applySnapshot,
          onPresence: (onlineParticipantIds) => {
            const online = new Set(onlineParticipantIds);
            setSnapshot((current) => {
              const next = {
                ...current,
                members: current.members.map((member) => ({
                  ...member,
                  online: online.has(member.id),
                })),
              };
              snapshotRef.current = next;
              return next;
            });
          },
          onStatus: setSyncStatus,
          signal: abort.signal,
        });
        if (disposed || abort.signal.aborted) {
          await nextDisconnect();
          return;
        }
        disconnect = nextDisconnect;
      } catch {
        if (!disposed) setSyncStatus("offline");
        if (connectionAbort === abort) connectionAbort = undefined;
      }
    };

    const start = () => {
      if (startInFlight) return startInFlight;
      const pending = connect();
      startInFlight = pending;
      const clear = () => {
        if (startInFlight === pending) startInFlight = undefined;
      };
      void pending.then(clear, clear);
      return pending;
    };

    const handleOffline = () => setSyncStatus("offline");
    const handleOnline = () => void start();
    window.addEventListener("offline", handleOffline);
    window.addEventListener("online", handleOnline);
    void start();

    return () => {
      disposed = true;
      connectionAbort?.abort();
      outboxRef.current = null;
      window.removeEventListener("offline", handleOffline);
      window.removeEventListener("online", handleOnline);
      void disconnect?.();
    };
  }, [applySnapshot, enableRealtime, initialSnapshot.currentParticipantId, initialSnapshot.roomId]);

  async function persistLine(
    item: MenuItem,
    existing: OrderLineView | undefined,
    selection: { selectedOptions: SelectedOption[]; quantity: number },
  ) {
    setPending(true);
    setError(null);
    const input: OrderLineInput = {
        mutationId: mutationId(),
        itemId: item.id,
        selectedOptions: selection.selectedOptions,
        quantity: selection.quantity,
        expectedVersion: existing?.version ?? null,
    };
    try {
      const line = await saveLine(input);
      setSnapshot((current) => ({
        ...current,
        orderLines: [
          ...current.orderLines.filter(
            (candidate) => candidate.id !== existing?.id && candidate.id !== line.id,
          ),
          line,
        ],
      }));
      markChanged(line.id);
    } catch (cause) {
      if (
        enableRealtime &&
        outboxRef.current &&
        (cause instanceof TypeError ||
          syncStatus === "offline" ||
          navigator.onLine === false)
      ) {
        outboxRef.current.enqueue(input);
        setSyncStatus("offline");
        setCustomizer(null);
        return;
      }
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

  async function removeDirectly(line: OrderLineView) {
    try {
      await removeExisting(line);
      tabRefs.current[selectedTab]?.focus();
    } catch {
      // removeExisting already exposes the recoverable failure in the UI.
    }
  }

  function selectTab(tab: TabId, focus = false) {
    setSelectedTab(tab);
    if (focus) tabRefs.current[tab]?.focus();
  }

  function handleTabKeyDown(event: KeyboardEvent<HTMLButtonElement>, tab: TabId) {
    const index = tabs.findIndex((candidate) => candidate.id === tab);
    let nextIndex: number | null = null;
    if (event.key === "ArrowRight") nextIndex = (index + 1) % tabs.length;
    if (event.key === "ArrowLeft") nextIndex = (index - 1 + tabs.length) % tabs.length;
    if (event.key === "Home") nextIndex = 0;
    if (event.key === "End") nextIndex = tabs.length - 1;
    if (nextIndex === null) return;
    event.preventDefault();
    const nextTab = tabs[nextIndex];
    if (nextTab) selectTab(nextTab.id, true);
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
        {editable && !readOnly ? (
          <div className="order-line-actions">
            <button type="button" disabled={pending} onClick={(event) => setCustomizer({ item, line, origin: event.currentTarget })}>編輯 {item.name}</button>
            <button type="button" disabled={pending} onClick={() => void removeDirectly(line)}>移除 {item.name}</button>
          </div>
        ) : null}
      </li>
    );
  }

  if (finalSnapshot) return <OrderSummary snapshot={finalSnapshot} />;

  return (
    <div className="ordering-room">
      <header className="room-header">
        <div>
          <p className="eyebrow">協作點餐</p>
          <h1>點餐房</h1>
          <p>{snapshot.members.length} 位成員</p>
        </div>
        {currentMember?.role === "host" && !readOnly ? (
          <button
            type="button"
            className="secondary-action"
            onClick={() => {
              setLockError(null);
              setLockDialogOpen(true);
            }}
          >
            結束點餐
          </button>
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

      {markNoticeRead ? (
        <RoomNotices
          notices={snapshot.notices}
          currentParticipantId={snapshot.currentParticipantId}
          onMarkRead={async (noticeId) => {
            await markNoticeRead(noticeId);
          }}
        />
      ) : null}

      {syncStatus === "syncing" ? <p role="status" className="sync-status">同步中</p> : null}
      {syncStatus === "offline" ? <p role="status" className="sync-status">離線</p> : null}
      {syncStatus === "locked" ? (
        <p role="status" className="sync-status sync-status-error">無法同步：點餐已結束</p>
      ) : null}

      <div className="order-tab-list" role="tablist" aria-label="點餐檢視">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            ref={(node) => {
              tabRefs.current[tab.id] = node;
            }}
            id={`tab-${tab.id}`}
            aria-selected={selectedTab === tab.id}
            aria-controls={`panel-${tab.id}`}
            tabIndex={selectedTab === tab.id ? 0 : -1}
            onClick={() => selectTab(tab.id)}
            onKeyDown={(event) => handleTabKeyDown(event, tab.id)}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {error ? <p role="alert" className="mutation-error">{error}</p> : null}
      {readOnly ? <p role="status" className="locked-message">點餐已結束，目前為唯讀</p> : null}

      <section id={`panel-${selectedTab}`} role="tabpanel" aria-labelledby={`tab-${selectedTab}`} className="order-tab-panel">
        {selectedTab === "menu" ? (
          <MenuBrowser
            categories={snapshot.categories}
            orderLines={snapshot.orderLines}
            disabled={pending || readOnly}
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
          fallbackFocusElementId={`tab-${selectedTab}`}
          disabled={pending || readOnly}
          onClose={() => setCustomizer(null)}
          onSubmit={(selection) => persistLine(customizer.item, customizer.line, selection)}
          onRemove={customizer.line ? () => removeExisting(customizer.line!) : undefined}
        />
      ) : null}

      {lockDialogOpen ? (
        <div className="lock-dialog-backdrop">
          <section
            className="lock-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="lock-dialog-title"
          >
            <h2 id="lock-dialog-title">確認結束點餐</h2>
            <p>結束後所有人的餐點都會鎖定，無法再新增或修改。</p>
            {lockError ? <p role="alert">{lockError}</p> : null}
            <div>
              <button
                type="button"
                className="secondary-action"
                disabled={lockPending}
                onClick={() => setLockDialogOpen(false)}
              >
                返回檢查
              </button>
              <button
                type="button"
                className="danger-action"
                disabled={lockPending || !lockRoom}
                onClick={() => void confirmLock()}
              >
                {lockPending ? "結束中…" : "確認結束"}
              </button>
            </div>
          </section>
        </div>
      ) : null}
    </div>
  );
}
