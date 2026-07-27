import { notFound } from "next/navigation";
import { MenuReviewEditor } from "@/features/menu/ui/menu-review-editor";
import {
  loadMenuReview,
  MenuReviewError,
} from "@/features/menu/server/review";

interface ReviewPageProps {
  params: Promise<{ roomId: string }>;
}

export default async function ReviewPage({ params }: ReviewPageProps) {
  const { roomId } = await params;
  let review: Awaited<ReturnType<typeof loadMenuReview>>;
  try {
    review = await loadMenuReview(roomId);
  } catch (error) {
    if (error instanceof MenuReviewError) notFound();
    throw error;
  }

  return (
    <main className="page-shell menu-review-page">
      <header className="menu-review-header">
        <p className="eyebrow">主持人菜單檢查</p>
        <h1>檢查並發布菜單</h1>
        <p>先逐項確認辨識結果與價格，所有問題處理完成後即可發布。</p>
      </header>
      <MenuReviewEditor
        roomId={roomId}
        initialDraft={review.draft}
        imageUrls={review.imageUrls}
        initiallyPublished={review.roomStatus === "open"}
      />
    </main>
  );
}
