import { JoinRoomForm } from "@/features/participants/ui/join-room-form";

export default function JoinByCodePage() {
  return (
    <main className="page-shell">
      <p className="eyebrow">加入點餐房</p>
      <h1>輸入房間代碼</h1>
      <p>輸入桌上分享的六位代碼，再取一個房內暱稱。</p>
      <JoinRoomForm credential={{ kind: "roomCode" }} />
    </main>
  );
}
