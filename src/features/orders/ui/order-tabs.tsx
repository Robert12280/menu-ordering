"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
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
import { Tabs, type TabItem } from "@/ui/tabs";
import { ItemCustomizer } from "./item-customizer";
import { LockOrderDialog } from "./lock-order-dialog";
import { MemberStrip } from "./member-strip";
import { MenuBrowser } from "./menu-browser";
import { OrderDock } from "./order-dock";
import { OrderLine } from "./order-line";
import { OrderRoomHeader } from "./order-room-header";
import { OrderSummary } from "./order-summary";
import { OrderSyncNotice } from "./order-sync-notice";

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

const tabs = [
  {
    value: "menu",
    label: "菜單",
    tabId: "order-tab-menu",
    panelId: "order-panel-menu",
  },
  {
    value: "everyone",
    label: "大家點了",
    tabId: "order-tab-everyone",
    panelId: "order-panel-everyone",
  },
  {
    value: "mine",
    label: "我的餐點",
    tabId: "order-tab-mine",
    panelId: "order-panel-mine",
  },
] as const satisfies readonly TabItem<TabId>[];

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
  const [lockOrigin, setLockOrigin] = useState<HTMLButtonElement | null>(null);
  const [highlighted, setHighlighted] = useState<Set<string>>(new Set());
  const [queuedCount, setQueuedCount] = useState(0);
  const [hadQueuedChanges, setHadQueuedChanges] = useState(false);
  const [syncStatus, setSyncStatus] = useState<RoomSyncStatus | null>(
    enableRealtime ? "syncing" : null,
  );
  const timers = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());
  const snapshotRef = useRef(snapshot);
  const outboxRef = useRef<OrderOutbox | null>(null);
  const focusTabAfterCustomizerClose = useRef(false);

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
    const persistedQueuedCount = outbox.entries().length;
    queueMicrotask(() => {
      if (disposed) return;
      setQueuedCount(persistedQueuedCount);
      if (persistedQueuedCount > 0) setHadQueuedChanges(true);
    });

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
          replay: async (latestSnapshot, signal) => {
            try {
              const result = await outbox.replay(latestSnapshot, signal);
              if (result.replayed.length > 0 || result.discarded > 0) {
                setHadQueuedChanges(true);
              }
              return result;
            } finally {
              setQueuedCount(outbox.entries().length);
            }
          },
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
        setQueuedCount((count) => count + 1);
        setHadQueuedChanges(true);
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
      selectTab(selectedTab, true);
    } catch {
      // removeExisting already exposes the recoverable failure in the UI.
    }
  }

  function selectTab(tab: TabId, focus = false) {
    setSelectedTab(tab);
    if (!focus) return;
    const next = tabs.find((candidate) => candidate.value === tab);
    document.getElementById(next?.tabId ?? "")?.focus();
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
      <OrderLine
        key={line.id}
        lineId={line.id}
        itemName={item.name}
        optionNames={selectedNames}
        quantity={line.quantity}
        subtotalTwd={lineTotal(line)}
        highlighted={highlighted.has(line.id)}
        editable={editable && !readOnly}
        pending={pending}
        onEdit={
          editable && !readOnly
            ? (origin) => setCustomizer({ item, line, origin })
            : undefined
        }
        onRemove={
          editable && !readOnly
            ? () => void removeDirectly(line)
            : undefined
        }
      />
    );
  }

  if (finalSnapshot) {
    return <OrderSummary snapshot={finalSnapshot} focusOnMount />;
  }

  const activeTab = tabs.find((tab) => tab.value === selectedTab) ?? tabs[0];

  return (
    <div className="ordering-room">
      <OrderRoomHeader
        memberCount={snapshot.members.length}
        canLock={currentMember?.role === "host" && !readOnly}
        onOpenLock={(origin) => {
          setLockError(null);
          setLockOrigin(origin);
          setLockDialogOpen(true);
        }}
      />

      <MemberStrip
        members={snapshot.members}
        currentParticipantId={snapshot.currentParticipantId}
      />

      {markNoticeRead ? (
        <RoomNotices
          notices={snapshot.notices}
          currentParticipantId={snapshot.currentParticipantId}
          onMarkRead={async (noticeId) => {
            await markNoticeRead(noticeId);
          }}
        />
      ) : null}

      <OrderSyncNotice
        status={
          snapshot.status === "locked" ? "locked" : syncStatus
        }
        queuedCount={queuedCount}
        hadQueuedChanges={hadQueuedChanges}
      />

      <div className="order-room-tabs">
        <Tabs
          label="點餐檢視"
          value={selectedTab}
          onValueChange={(tab) => selectTab(tab)}
          items={tabs}
        />
      </div>

      {error ? <p role="alert" className="mutation-error">{error}</p> : null}

      <section
        id={activeTab.panelId}
        role="tabpanel"
        aria-labelledby={activeTab.tabId}
        className="order-tab-panel"
      >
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

      <OrderDock
        quantity={myQuantity}
        amountTwd={myAmount}
        onOpenMine={() => selectTab("mine", true)}
      />

      {customizer ? (
        <ItemCustomizer
          item={customizer.item}
          initialLine={customizer.line}
          originElement={customizer.origin}
          disabled={pending || readOnly}
          onClose={() => {
            setCustomizer(null);
            if (focusTabAfterCustomizerClose.current) {
              focusTabAfterCustomizerClose.current = false;
              selectTab(selectedTab, true);
            }
          }}
          onSubmit={(selection) => persistLine(customizer.item, customizer.line, selection)}
          onRemove={
            customizer.line
              ? async () => {
                  await removeExisting(customizer.line!);
                  focusTabAfterCustomizerClose.current = true;
                }
              : undefined
          }
        />
      ) : null}

      <LockOrderDialog
        open={lockDialogOpen}
        pending={lockPending}
        error={lockError}
        confirmDisabled={!lockRoom}
        originElement={lockOrigin}
        onClose={() => {
          setLockDialogOpen(false);
          setLockOrigin(null);
        }}
        onConfirm={() => void confirmLock()}
      />
    </div>
  );
}
