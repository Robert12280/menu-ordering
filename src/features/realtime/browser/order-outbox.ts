"use client";

import type { OrderLineInput } from "@/features/orders/domain/order";
import type { RoomSnapshot } from "@/features/rooms/domain/room-snapshot";

export interface OrderOutboxEntry {
  input: OrderLineInput;
  createdAt: string;
}

interface PersistedOrderOutbox {
  schemaVersion: 1;
  entries: OrderOutboxEntry[];
}

export interface OrderOutboxReplayResult {
  replayed: unknown[];
  discarded: number;
  reason?: "無法同步：點餐已結束";
}

type Fetcher = (
  input: string | URL | Request,
  init?: RequestInit,
) => Promise<Response>;

export interface OrderOutboxOptions {
  roomId: string;
  participantId: string;
  storage?: Pick<Storage, "getItem" | "setItem" | "removeItem">;
  fetcher?: Fetcher;
  now?: () => string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isOrderLineInput(value: unknown): value is OrderLineInput {
  if (!isRecord(value) || !Array.isArray(value.selectedOptions)) return false;
  return (
    typeof value.mutationId === "string" &&
    typeof value.itemId === "string" &&
    Number.isInteger(value.quantity) &&
    (value.expectedVersion === null || Number.isInteger(value.expectedVersion)) &&
    value.selectedOptions.every(
      (option) =>
        isRecord(option) &&
        typeof option.groupId === "string" &&
        typeof option.optionId === "string",
    )
  );
}

function cloneEntry(entry: OrderOutboxEntry): OrderOutboxEntry {
  return {
    input: {
      ...entry.input,
      selectedOptions: entry.input.selectedOptions.map((option) => ({ ...option })),
    },
    createdAt: entry.createdAt,
  };
}

function parseEntries(value: string | null): OrderOutboxEntry[] {
  if (!value) return [];
  try {
    const parsed: unknown = JSON.parse(value);
    if (
      !isRecord(parsed) ||
      parsed.schemaVersion !== 1 ||
      !Array.isArray(parsed.entries)
    ) {
      return [];
    }
    const seen = new Set<string>();
    return parsed.entries
      .filter(
        (entry): entry is OrderOutboxEntry =>
          isRecord(entry) &&
          typeof entry.createdAt === "string" &&
          isOrderLineInput(entry.input),
      )
      .sort((left, right) => left.createdAt.localeCompare(right.createdAt))
      .filter((entry) => {
        if (seen.has(entry.input.mutationId)) return false;
        seen.add(entry.input.mutationId);
        return true;
      })
      .map(cloneEntry);
  } catch {
    return [];
  }
}

export class OrderOutbox {
  private readonly key: string;
  private readonly storage: Pick<Storage, "getItem" | "setItem" | "removeItem">;
  private readonly fetcher: Fetcher;
  private readonly now: () => string;
  private pending: OrderOutboxEntry[];
  private replayInFlight: Promise<OrderOutboxReplayResult> | undefined;

  constructor({
    roomId,
    participantId,
    storage = globalThis.localStorage,
    fetcher = globalThis.fetch.bind(globalThis),
    now = () => new Date().toISOString(),
  }: OrderOutboxOptions) {
    this.key = `order-outbox:${roomId}:${participantId}`;
    this.storage = storage;
    this.fetcher = fetcher;
    this.now = now;
    this.pending = parseEntries(this.storage.getItem(this.key));
  }

  entries() {
    return this.pending.map(cloneEntry);
  }

  enqueue(input: OrderLineInput) {
    if (this.pending.some((entry) => entry.input.mutationId === input.mutationId)) {
      return;
    }
    this.pending.push(cloneEntry({ input, createdAt: this.now() }));
    this.pending.sort((left, right) => left.createdAt.localeCompare(right.createdAt));
    this.persist();
  }

  replay(snapshot: RoomSnapshot, signal?: AbortSignal): Promise<OrderOutboxReplayResult> {
    if (this.replayInFlight) return this.replayInFlight;
    const pending = this.runReplay(snapshot, signal);
    this.replayInFlight = pending;
    const clear = () => {
      if (this.replayInFlight === pending) this.replayInFlight = undefined;
    };
    void pending.then(clear, clear);
    return pending;
  }

  private async runReplay(
    snapshot: RoomSnapshot,
    signal?: AbortSignal,
  ): Promise<OrderOutboxReplayResult> {
    signal?.throwIfAborted();
    if (snapshot.status !== "open") {
      const discarded = this.pending.length;
      this.pending = [];
      this.persist();
      return {
        replayed: [],
        discarded,
        reason: "無法同步：點餐已結束",
      };
    }

    const replayed: unknown[] = [];
    for (const entry of [...this.pending]) {
      signal?.throwIfAborted();
      let response = await this.send(snapshot.roomId, entry.input, signal);
      signal?.throwIfAborted();
      if (response.status === 409) {
        const conflict: unknown = await response.json();
        signal?.throwIfAborted();
        const latestVersion =
          isRecord(conflict) &&
          isRecord(conflict.line) &&
          typeof conflict.line.version === "number"
            ? conflict.line.version
            : null;
        if (latestVersion === null) throw new Error("invalid_conflict_response");
        entry.input = { ...entry.input, expectedVersion: latestVersion };
        const stored = this.pending.find(
          (candidate) => candidate.input.mutationId === entry.input.mutationId,
        );
        if (stored) stored.input = cloneEntry(entry).input;
        this.persist();
        response = await this.send(snapshot.roomId, entry.input, signal);
        signal?.throwIfAborted();
      }

      if (response.status === 423) {
        const discarded = this.pending.length;
        this.pending = [];
        this.persist();
        return {
          replayed,
          discarded,
          reason: "無法同步：點餐已結束",
        };
      }
      if (!response.ok) throw new Error(`order_replay_failed:${response.status}`);

      const body: unknown = await response.json();
      signal?.throwIfAborted();
      replayed.push(isRecord(body) ? body.line : undefined);
      this.pending = this.pending.filter(
        (candidate) => candidate.input.mutationId !== entry.input.mutationId,
      );
      this.persist();
    }
    return { replayed, discarded: 0 };
  }

  private send(roomId: string, input: OrderLineInput, signal?: AbortSignal) {
    return this.fetcher(`/api/rooms/${roomId}/orders`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
      signal,
    });
  }

  private persist() {
    if (this.pending.length === 0) {
      this.storage.removeItem(this.key);
      return;
    }
    const value: PersistedOrderOutbox = {
      schemaVersion: 1,
      entries: this.pending.map(cloneEntry),
    };
    this.storage.setItem(this.key, JSON.stringify(value));
  }
}
