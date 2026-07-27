import { Button } from "@/ui/button";

interface OrderRoomHeaderProps {
  memberCount: number;
  canLock: boolean;
  onOpenLock: (origin: HTMLButtonElement) => void;
}

export function OrderRoomHeader({
  memberCount,
  canLock,
  onOpenLock,
}: OrderRoomHeaderProps) {
  return (
    <header className="room-header">
      <div>
        <p className="eyebrow">協作點餐</p>
        <h1>點餐房</h1>
        <p>{memberCount} 位成員</p>
      </div>
      {canLock ? (
        <Button
          variant="secondary"
          onClick={(event) => onOpenLock(event.currentTarget)}
        >
          結束點餐
        </Button>
      ) : null}
    </header>
  );
}
