"use client";

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import type { MenuItem } from "@/features/menu/domain/menu-snapshot";
import type {
  OrderLineView,
  SelectedOption,
} from "@/features/orders/domain/order";

interface CustomizerSelection {
  selectedOptions: SelectedOption[];
  quantity: number;
}

interface ItemCustomizerProps {
  item: MenuItem;
  initialLine?: OrderLineView;
  originElement: HTMLElement | null;
  fallbackFocusElementId?: string;
  disabled?: boolean;
  onClose: () => void;
  onSubmit: (selection: CustomizerSelection) => Promise<unknown> | unknown;
  onRemove?: () => Promise<unknown> | unknown;
}

function selectedIds(line?: OrderLineView) {
  return new Set(line?.selectedOptions.map((option) => option.optionId) ?? []);
}

export function ItemCustomizer({
  item,
  initialLine,
  originElement,
  fallbackFocusElementId,
  disabled = false,
  onClose,
  onSubmit,
  onRemove,
}: ItemCustomizerProps) {
  const sheetRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const focusReturnRef = useRef<HTMLElement | null>(originElement);
  const [selected, setSelected] = useState(() => selectedIds(initialLine));
  const [quantity, setQuantity] = useState(initialLine?.quantity ?? 1);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const optionsLocked = initialLine !== undefined;

  const groupCounts = useMemo(
    () =>
      new Map(
        item.optionGroups.map((group) => [
          group.id,
          group.options.filter((option) => selected.has(option.id)).length,
        ]),
      ),
    [item.optionGroups, selected],
  );
  const requirementsPass = item.optionGroups.every((group) => {
    const count = groupCounts.get(group.id) ?? 0;
    return count >= group.minSelect && count <= group.maxSelect;
  });
  const unitPrice = item.basePriceTwd + item.optionGroups.reduce(
    (total, group) =>
      total +
      group.options.reduce(
        (groupTotal, option) =>
          groupTotal + (selected.has(option.id) ? option.priceDeltaTwd : 0),
        0,
      ),
    0,
  );

  useEffect(() => {
    focusReturnRef.current = originElement;
    closeRef.current?.focus();
    return () => {
      const target = focusReturnRef.current?.isConnected
        ? focusReturnRef.current
        : fallbackFocusElementId
          ? document.getElementById(fallbackFocusElementId)
          : null;
      target?.focus();
    };
  }, [fallbackFocusElementId, originElement]);

  function close(returnFocusTo = originElement) {
    const target = returnFocusTo?.isConnected
      ? returnFocusTo
      : fallbackFocusElementId
        ? document.getElementById(fallbackFocusElementId)
        : null;
    focusReturnRef.current = target;
    target?.focus();
    onClose();
  }

  function trapFocus(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      close();
      return;
    }
    if (event.key !== "Tab") return;
    const focusable = Array.from(
      sheetRef.current?.querySelectorAll<HTMLElement>(
        'button:not(:disabled), input:not(:disabled), [href], [tabindex]:not([tabindex="-1"])',
      ) ?? [],
    );
    if (focusable.length === 0) return;
    const first = focusable[0];
    const last = focusable.at(-1);
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last?.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  function choose(groupId: string, optionId: string | null, single: boolean) {
    if (optionsLocked) return;
    const group = item.optionGroups.find((candidate) => candidate.id === groupId);
    if (!group) return;
    setSelected((current) => {
      const next = new Set(current);
      if (single) {
        group.options.forEach((option) => next.delete(option.id));
        if (optionId) next.add(optionId);
      } else if (optionId && next.has(optionId)) {
        next.delete(optionId);
      } else if (optionId &&
        group.options.filter((option) => next.has(option.id)).length <
        group.maxSelect
      ) {
        next.add(optionId);
      }
      return next;
    });
  }

  async function submit() {
    if (!requirementsPass || pending || disabled) return;
    setPending(true);
    setError(null);
    try {
      const selectedOptions = initialLine?.selectedOptions ??
        item.optionGroups.flatMap((group) =>
          group.options
            .filter((option) => selected.has(option.id))
            .map((option) => ({ groupId: group.id, optionId: option.id })),
        );
      await onSubmit({ selectedOptions, quantity });
      close();
    } catch {
      setError("儲存失敗，請再試一次");
    } finally {
      setPending(false);
    }
  }

  async function remove() {
    if (!onRemove || pending || disabled) return;
    setPending(true);
    setError(null);
    try {
      await onRemove();
      close(null);
    } catch {
      setError("移除失敗，請再試一次");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="order-sheet-backdrop" onMouseDown={(event) => {
      if (event.target === event.currentTarget) close();
    }}>
      <div
        ref={sheetRef}
        className="item-customizer"
        role="dialog"
        aria-modal="true"
        aria-labelledby={`customizer-${item.id}`}
        onKeyDown={trapFocus}
      >
        <header>
          <div>
            <p className="eyebrow">自訂品項</p>
            <h2 id={`customizer-${item.id}`}>自訂{item.name}</h2>
            {item.description ? <p>{item.description}</p> : null}
          </div>
          <button ref={closeRef} type="button" className="icon-button" aria-label="關閉" onClick={() => close()}>×</button>
        </header>

        <div className="customizer-options">
          {optionsLocked ? <p className="option-rule">選項已鎖定，請刪除後重選</p> : null}
          {item.optionGroups.map((group) => {
            const count = groupCounts.get(group.id) ?? 0;
            const invalid = count < group.minSelect;
            return (
              <fieldset key={group.id} aria-describedby={invalid ? `required-${group.id}` : undefined}>
                <legend>{group.name}</legend>
                <p className="option-rule">
                  {group.minSelect > 0 ? "必選" : "選填"} · 最多 {group.maxSelect} 項
                </p>
                {invalid ? (
                  <p id={`required-${group.id}`} className="required-option-message">
                    {group.maxSelect === 1
                      ? `${group.name}為必選，請選擇 ${group.minSelect} 項`
                      : `${group.name}為必選，請至少選擇 ${group.minSelect} 項`}
                  </p>
                ) : null}
                <div className="option-list">
                  {group.minSelect === 0 && group.maxSelect === 1 ? (
                    <label>
                      <span>
                        <input
                          type="radio"
                          name={`group-${group.id}`}
                          aria-label={`不選擇${group.name}`}
                          checked={count === 0}
                          disabled={disabled || pending || optionsLocked}
                          onChange={() => choose(group.id, null, true)}
                        />
                        不選擇
                      </span>
                      <span>不加價</span>
                    </label>
                  ) : null}
                  {group.options.map((option) => {
                    const checked = selected.has(option.id);
                    const atLimit = count >= group.maxSelect;
                    return (
                      <label key={option.id}>
                        <span>
                          <input
                            type={group.maxSelect === 1 ? "radio" : "checkbox"}
                            name={`group-${group.id}`}
                            aria-label={option.name}
                            checked={checked}
                            disabled={
                              disabled ||
                              pending ||
                              optionsLocked ||
                              (group.maxSelect > 1 && !checked && atLimit)
                            }
                            onChange={() => choose(group.id, option.id, group.maxSelect === 1)}
                          />
                          {option.name}
                        </span>
                        <span>{option.priceDeltaTwd > 0 ? `+NT$${option.priceDeltaTwd}` : "不加價"}</span>
                      </label>
                    );
                  })}
                </div>
              </fieldset>
            );
          })}
        </div>

        <div className="quantity-control">
          <span>數量</span>
          <div>
            <button type="button" aria-label="減少數量" disabled={disabled || pending || quantity <= 1} onClick={() => setQuantity((value) => Math.max(1, value - 1))}>−</button>
            <input aria-label="數量" type="number" min={1} max={99} readOnly value={quantity} />
            <button type="button" aria-label="增加數量" disabled={disabled || pending || quantity >= 99} onClick={() => setQuantity((value) => Math.min(99, value + 1))}>＋</button>
          </div>
        </div>

        {error ? <p role="alert" className="mutation-error">{error}</p> : null}
        <footer>
          <p>單價 NT${unitPrice.toLocaleString("zh-TW")}</p>
          {initialLine && onRemove ? (
            <button type="button" className="danger-action" disabled={disabled || pending} onClick={() => void remove()}>移除此筆</button>
          ) : null}
          <button type="button" className="primary-action" disabled={disabled || pending || !requirementsPass} onClick={() => void submit()}>
            {pending ? "儲存中…" : initialLine ? "更新我的點餐" : "加入我的點餐"}
          </button>
        </footer>
      </div>
    </div>
  );
}
