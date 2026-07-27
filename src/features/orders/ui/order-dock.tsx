import { Button } from "@/ui/button";

export interface OrderDockProps {
  quantity: number;
  amountTwd: number;
  onOpenMine: () => void;
}

export function OrderDock({
  quantity,
  amountTwd,
  onOpenMine,
}: OrderDockProps) {
  const amount = `NT$${amountTwd.toLocaleString("zh-TW")}`;
  return (
    <div className="my-order-dock" aria-label="我的餐點總計">
      <span>我的餐點 {quantity} 份</span>
      <strong>{amount}</strong>
      <Button
        variant="secondary"
        aria-label={`查看我的餐點，${quantity} 份，${amount}`}
        onClick={onOpenMine}
      >
        查看
      </Button>
    </div>
  );
}
