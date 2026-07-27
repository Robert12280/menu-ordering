import { notFound, redirect } from "next/navigation";
import { loadRecognitionProgress } from "@/features/menu/server/recognition-progress";
import { RecognitionResume } from "@/features/menu/ui/recognition-resume";
import {
  getOwnedRoom,
  OwnedRoomAccessError,
} from "@/features/rooms/server/owned-rooms";
import { ButtonLink } from "@/ui/button";

interface ResumeRoomPageProps {
  params: Promise<{ roomId: string }>;
}

function ExpiredRoom() {
  return (
    <main className="app-page narrow-page">
      <p className="eyebrow">410 · 房間已到期</p>
      <h1>房間已過期</h1>
      <p>菜單、成員與點餐資料已進入清理流程，無法再開啟。</p>
      <ButtonLink href="/" variant="text">返回首頁</ButtonLink>
    </main>
  );
}

function isExpired(expiresAt: string) {
  const expiresAtTime = Date.parse(expiresAt);
  if (!Number.isFinite(expiresAtTime)) {
    throw new Error("Invalid room expiration time");
  }
  return expiresAtTime <= Date.now();
}

export default async function ResumeRoomPage({
  params,
}: ResumeRoomPageProps) {
  const { roomId } = await params;
  let room: Awaited<ReturnType<typeof getOwnedRoom>>;

  try {
    room = await getOwnedRoom(roomId);
  } catch (error) {
    if (error instanceof OwnedRoomAccessError && error.code === "not_found") {
      notFound();
    }
    throw error;
  }

  if (room.status === "expired" || isExpired(room.expiresAt)) return <ExpiredRoom />;

  if (room.status === "reviewing") redirect(`/rooms/${roomId}/review`);
  if (room.status === "open" || room.status === "locked") {
    redirect(`/rooms/${roomId}`);
  }

  const progress = await loadRecognitionProgress(roomId);
  if (progress.roomStatus === "expired") return <ExpiredRoom />;
  if (progress.roomStatus === "reviewing") {
    redirect(`/rooms/${roomId}/review`);
  }
  if (progress.roomStatus === "open" || progress.roomStatus === "locked") {
    redirect(`/rooms/${roomId}`);
  }

  return (
    <main className="app-page narrow-page">
      <p className="eyebrow">房間辨識進度</p>
      <h1>恢復房間 {room.code}</h1>
      <p>你可以安全離開此頁，稍後再從首頁回來查看。</p>
      <RecognitionResume initialProgress={progress} />
      <ButtonLink href="/" variant="text">返回首頁</ButtonLink>
    </main>
  );
}
