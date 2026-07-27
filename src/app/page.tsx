import type { OwnedRoomSummary } from "@/features/rooms/domain/owned-room";
import {
  listOwnedRooms,
  OwnedRoomAccessError,
} from "@/features/rooms/server/owned-rooms";
import { OwnedRoomList } from "@/features/rooms/ui/owned-room-list";
import { ButtonLink } from "@/ui/button";

export default async function HomePage() {
  let rooms: OwnedRoomSummary[] = [];
  let roomListUnavailable = false;

  try {
    rooms = await listOwnedRooms();
  } catch (error) {
    if (error instanceof OwnedRoomAccessError && error.code === "query_failed") {
      roomListUnavailable = true;
    } else {
      throw error;
    }
  }

  return (
    <main className="app-page home-page">
      <section className="hero-card" aria-labelledby="home-title">
        <p className="eyebrow">同桌點餐小幫手</p>
        <h1 id="home-title">一起點餐，不再漏單</h1>
        <p>拍下菜單、分享房間，大家用自己的手機完成點餐。</p>
        <div className="hero-actions">
          <ButtonLink href="/rooms/new">建立點餐房</ButtonLink>
          <ButtonLink href="/join" variant="secondary">加入朋友的房間</ButtonLink>
        </div>
      </section>
      <OwnedRoomList rooms={rooms} unavailable={roomListUnavailable} />
      <ButtonLink className="privacy-action" href="/privacy" variant="text">隱私說明</ButtonLink>
    </main>
  );
}
