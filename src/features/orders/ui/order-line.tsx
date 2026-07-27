import { Button } from "@/ui/button";

export interface OrderLineProps {
  lineId: string;
  itemName: string;
  optionNames: string[];
  quantity: number;
  subtotalTwd: number;
  highlighted: boolean;
  editable: boolean;
  pending: boolean;
  onEdit?: (origin: HTMLButtonElement) => void;
  onRemove?: () => void;
}

export function OrderLine({
  lineId,
  itemName,
  optionNames,
  quantity,
  subtotalTwd,
  highlighted,
  editable,
  pending,
  onEdit,
  onRemove,
}: OrderLineProps) {
  return (
    <li
      className={highlighted ? "order-line is-updated" : "order-line"}
      data-testid={`order-line-${lineId}`}
      data-highlighted={highlighted ? "true" : "false"}
    >
      <div>
        <strong>{itemName}</strong>
        {optionNames.length > 0 ? <p>{optionNames.join("、")}</p> : null}
      </div>
      <span>{quantity} 份</span>
      <span>小計 NT${subtotalTwd.toLocaleString("zh-TW")}</span>
      {editable ? (
        <div className="order-line-actions">
          {onEdit ? (
            <Button
              variant="secondary"
              disabled={pending}
              aria-label={`編輯 ${itemName}`}
              onClick={(event) => onEdit(event.currentTarget)}
            >
              編輯
            </Button>
          ) : null}
          {onRemove ? (
            <Button
              variant="danger"
              className="order-line-remove"
              disabled={pending}
              aria-label={`移除 ${itemName}`}
              onClick={onRemove}
            >
              移除
            </Button>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}
