import { notFound, redirect } from "next/navigation";
import type { OrderLineInput } from "@/features/orders/domain/order";
import { lockRoom } from "@/features/orders/server/lock-room";
import { OrderTabs } from "@/features/orders/ui/order-tabs";
import {
  removeOrderLine,
  saveOrderLine,
} from "@/features/orders/server/orders";
import {
  getRoomSnapshot,
  markRoomNoticeRead,
  RoomSnapshotError,
} from "@/features/rooms/server/snapshot";

interface RoomPageProps {
  params: Promise<{ roomId: string }>;
}

export default async function RoomPage({ params }: RoomPageProps) {
  const { roomId } = await params;
  let snapshot: Awaited<ReturnType<typeof getRoomSnapshot>>;
  try {
    snapshot = await getRoomSnapshot(roomId);
  } catch (error) {
    if (error instanceof RoomSnapshotError) notFound();
    throw error;
  }

  async function saveLine(input: OrderLineInput) {
    "use server";
    return saveOrderLine({ roomId, ...input });
  }

  async function removeLine(input: {
    lineId: string;
    mutationId: string;
    expectedVersion: number;
  }) {
    "use server";
    return removeOrderLine({ roomId, ...input });
  }

  async function markNoticeRead(noticeId: string) {
    "use server";
    return markRoomNoticeRead({ roomId, noticeId });
  }

  async function lockOrder(expectedVersion: number) {
    "use server";
    await lockRoom({ roomId, expectedVersion });
    redirect(`/rooms/${roomId}/summary`);
  }

  return (
    <main className="ordering-page-shell">
      <OrderTabs
        initialSnapshot={snapshot}
        saveLine={saveLine}
        removeLine={removeLine}
        lockRoom={lockOrder}
        markNoticeRead={markNoticeRead}
        enableRealtime
      />
    </main>
  );
}
