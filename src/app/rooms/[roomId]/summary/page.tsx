import { notFound } from "next/navigation";
import { OrderSummary } from "@/features/orders/ui/order-summary";
import {
  getRoomSnapshot,
  RoomSnapshotError,
} from "@/features/rooms/server/snapshot";

interface SummaryPageProps {
  params: Promise<{ roomId: string }>;
}

export default async function SummaryPage({ params }: SummaryPageProps) {
  const { roomId } = await params;
  let snapshot: Awaited<ReturnType<typeof getRoomSnapshot>>;
  try {
    snapshot = await getRoomSnapshot(roomId);
  } catch (error) {
    if (error instanceof RoomSnapshotError) notFound();
    throw error;
  }
  if (snapshot.status !== "locked") notFound();

  return (
    <main className="app-page summary-page">
      <OrderSummary snapshot={snapshot} />
    </main>
  );
}
