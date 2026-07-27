import { JoinRoomForm } from "@/features/participants/ui/join-room-form";
import { ButtonLink } from "@/ui/button";

interface JoinByInvitePageProps {
  params: Promise<{ inviteToken: string }>;
}

export default async function JoinByInvitePage({
  params,
}: JoinByInvitePageProps) {
  const { inviteToken } = await params;

  return (
    <main className="app-page narrow-page">
      <p className="eyebrow">加入點餐房</p>
      <h1>設定房內暱稱</h1>
      <p>加入後，這台裝置會在房間開放期間保留你的點餐身分。</p>
      <JoinRoomForm credential={{ kind: "inviteToken", inviteToken }} />
      <ButtonLink href="/" variant="text">返回首頁</ButtonLink>
    </main>
  );
}
