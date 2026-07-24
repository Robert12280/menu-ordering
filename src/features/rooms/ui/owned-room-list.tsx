import Link from "next/link";
import {
  OWNED_ROOM_STATUS_LABELS,
  type OwnedRoomSummary,
} from "@/features/rooms/domain/owned-room";

const createdAtFormatter = new Intl.DateTimeFormat("zh-TW", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Asia/Taipei",
});

export function OwnedRoomList({
  rooms,
  unavailable,
}: {
  rooms: OwnedRoomSummary[];
  unavailable: boolean;
}) {
  return (
    <section className="owned-rooms" aria-labelledby="owned-rooms-title">
      <h2 id="owned-rooms-title">我的房間</h2>
      {unavailable ? (
        <p role="alert">目前無法載入你的房間，請稍後再試。</p>
      ) : rooms.length === 0 ? (
        <p>你還沒有建立可返回的房間。</p>
      ) : (
        <ul>
          {rooms.map((room) => (
            <li key={room.id}>
              <div>
                <strong>房間 {room.code}</strong>
                <span>{OWNED_ROOM_STATUS_LABELS[room.status]}</span>
                <time dateTime={room.createdAt}>
                  建立於 {createdAtFormatter.format(new Date(room.createdAt))}
                </time>
              </div>
              <Link
                className="secondary-action"
                href={`/rooms/${room.id}/resume`}
                aria-label={`回到房間 ${room.code}`}
              >
                回到房間
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
