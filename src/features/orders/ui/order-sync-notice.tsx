import type { RoomSyncStatus } from "@/features/realtime/browser/room-channel";
import { InlineNotice } from "@/ui/inline-notice";

export interface OrderSyncNoticeProps {
  status: RoomSyncStatus | null;
  queuedCount?: number;
  hadDiscardedQueuedChanges?: boolean;
}

export function OrderSyncNotice({
  status,
  queuedCount = 0,
  hadDiscardedQueuedChanges = false,
}: OrderSyncNoticeProps) {
  if (status === "syncing") {
    return (
      <InlineNotice className="sync-status">
        同步中
      </InlineNotice>
    );
  }

  if (status === "offline") {
    return (
      <InlineNotice className="sync-status">
        {queuedCount > 0
          ? `目前離線，${queuedCount} 筆變更會在恢復連線後同步`
          : "離線"}
      </InlineNotice>
    );
  }

  if (status === "locked") {
    return (
      <InlineNotice className="sync-status sync-status-locked">
        {queuedCount > 0
          ? `點餐已結束，房間目前為唯讀，${queuedCount} 筆離線變更無法套用`
          : hadDiscardedQueuedChanges
            ? "點餐已結束，房間目前為唯讀，離線變更無法套用"
            : "點餐已結束，房間目前為唯讀"}
      </InlineNotice>
    );
  }

  return null;
}
