"use client";

import { useMemo, useState } from "react";
import { Button } from "@/ui/button";
import { InlineNotice } from "@/ui/inline-notice";
import type { RoomNoticeView } from "../domain/room-snapshot";

interface RoomNoticesProps {
  notices: RoomNoticeView[];
  currentParticipantId: string;
  onMarkRead: (noticeId: string) => Promise<void>;
}

function twd(amount: number): string {
  return `NT$${amount.toLocaleString("zh-TW")}`;
}

export function RoomNotices({
  notices,
  currentParticipantId,
  onMarkRead,
}: RoomNoticesProps) {
  const [locallyRead, setLocallyRead] = useState<Set<string>>(new Set());
  const [pendingId, setPendingId] = useState<string>();
  const [errorId, setErrorId] = useState<string>();
  const unread = useMemo(
    () =>
      notices.filter(
        (notice) =>
          notice.readAt === null &&
          !locallyRead.has(notice.id) &&
          (notice.affectedParticipantId === null ||
            notice.affectedParticipantId === currentParticipantId),
      ),
    [currentParticipantId, locallyRead, notices],
  );

  if (unread.length === 0) return null;

  async function markRead(noticeId: string) {
    setPendingId(noticeId);
    setErrorId(undefined);
    try {
      await onMarkRead(noticeId);
      setLocallyRead((current) => new Set(current).add(noticeId));
    } catch {
      setErrorId(noticeId);
    } finally {
      setPendingId(undefined);
    }
  }

  return (
    <section className="room-notices" aria-label="點餐異動通知">
      <h2>點餐異動</h2>
      <ul>
        {unread.map((notice) => {
          const itemName = notice.itemName ?? "餐點";
          return (
            <li key={notice.id}>
              <InlineNotice className="room-notice">
                <div>
                  <strong>{itemName}</strong>
                  {notice.kind === "price_changed" &&
                  notice.previousUnitPriceTwd !== undefined &&
                  notice.unitPriceTwd !== undefined &&
                  notice.unitPriceTwd !== null ? (
                    <p>
                      價格由 {twd(notice.previousUnitPriceTwd)} 調整為{" "}
                      {twd(notice.unitPriceTwd)}
                    </p>
                  ) : notice.kind === "order_cancelled" ? (
                    <p>
                      {notice.previousUnitPriceTwd === undefined
                        ? "已從點餐中取消"
                        : `金額由 ${twd(notice.previousUnitPriceTwd)} 調整為已取消`}
                    </p>
                  ) : (
                    <p>{notice.message}</p>
                  )}
                </div>
                {notice.affectedParticipantId === currentParticipantId ? (
                  <>
                    <Button
                      variant="text"
                      pending={pendingId === notice.id}
                      onClick={() => void markRead(notice.id)}
                      aria-label={`將${itemName}通知標為已讀`}
                    >
                      {pendingId === notice.id ? "處理中" : "標為已讀"}
                    </Button>
                    {errorId === notice.id ? (
                      <InlineNotice tone="danger">
                        無法標記通知，請重試
                      </InlineNotice>
                    ) : null}
                  </>
                ) : null}
              </InlineNotice>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
