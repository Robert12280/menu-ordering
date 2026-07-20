import type { MenuItem } from "@/features/menu/domain/menu-snapshot";

export interface SelectedOption {
  groupId: string;
  optionId: string;
}

export interface OrderLineInput {
  mutationId: string;
  itemId: string;
  selectedOptions: SelectedOption[];
  quantity: number;
  expectedVersion: number | null;
}

export interface OrderLineView {
  id: string;
  participantId: string;
  itemId: string;
  selectedOptions: SelectedOption[];
  quantity: number;
  unitPriceTwd: number;
  version: number;
}

export type OrderPreflightIssue =
  | { code: "selection_count"; groupId: string }
  | { code: "unknown_option"; optionId: string }
  | { code: "option_from_another_item"; groupId: string }
  | { code: "duplicate_option"; optionId: string }
  | { code: "invalid_quantity" };

/** Produces a stable local ordering for cache keys only. */
export function canonicalizeOptions(selected: SelectedOption[]) {
  return [...selected].sort(
    (left, right) =>
      left.groupId.localeCompare(right.groupId) ||
      left.optionId.localeCompare(right.optionId),
  );
}

export async function optionSignature(selected: SelectedOption[]) {
  const value = canonicalizeOptions(selected)
    .map(({ optionId }) => optionId)
    .join(":");
  const bytes = new TextEncoder().encode(value);
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(
    new Uint8Array(hash),
    (byte) => byte.toString(16).padStart(2, "0"),
  ).join("");
}

/**
 * Gives the UI immediate, non-authoritative feedback from its current menu
 * snapshot. The database RPC remains the trust boundary for every mutation.
 */
export function preflightOrderLine(
  item: MenuItem,
  selected: SelectedOption[],
  quantity: number,
): OrderPreflightIssue[] {
  const issues: OrderPreflightIssue[] = [];
  const groups = new Map(item.optionGroups.map((group) => [group.id, group]));
  const seenOptions = new Set<string>();
  const selectedByGroup = new Map<string, number>();

  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 99) {
    issues.push({ code: "invalid_quantity" });
  }

  for (const selection of selected) {
    const group = groups.get(selection.groupId);
    if (!group) {
      issues.push({
        code: "option_from_another_item",
        groupId: selection.groupId,
      });
      continue;
    }
    if (!group.options.some((option) => option.id === selection.optionId)) {
      issues.push({ code: "unknown_option", optionId: selection.optionId });
      continue;
    }
    if (seenOptions.has(selection.optionId)) {
      issues.push({ code: "duplicate_option", optionId: selection.optionId });
      continue;
    }
    seenOptions.add(selection.optionId);
    selectedByGroup.set(
      selection.groupId,
      (selectedByGroup.get(selection.groupId) ?? 0) + 1,
    );
  }

  for (const group of item.optionGroups) {
    const count = selectedByGroup.get(group.id) ?? 0;
    if (count < group.minSelect || count > group.maxSelect) {
      issues.push({ code: "selection_count", groupId: group.id });
    }
  }

  return issues;
}

export function calculateUnitPrice(item: MenuItem, selected: SelectedOption[]) {
  const optionsByGroup = new Map(
    item.optionGroups.map((group) => [
      group.id,
      new Map(group.options.map((option) => [option.id, option.priceDeltaTwd])),
    ]),
  );
  return selected.reduce(
    (price, selection) =>
      price +
      (optionsByGroup.get(selection.groupId)?.get(selection.optionId) ?? 0),
    item.basePriceTwd,
  );
}

function selectionKey(selected: SelectedOption[]) {
  return canonicalizeOptions(selected)
    .map(({ groupId, optionId }) => `${groupId}:${optionId}`)
    .join("|");
}

export function findMatchingOrderLine(
  lines: OrderLineView[],
  itemId: string,
  selected: SelectedOption[],
) {
  const key = selectionKey(selected);
  return lines.find(
    (line) => line.itemId === itemId && selectionKey(line.selectedOptions) === key,
  );
}
