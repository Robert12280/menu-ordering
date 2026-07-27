import Link from "next/link";
import type { UploadedMenuImage } from "./menu-upload-form";

export type RecognitionStatus =
  | "queued"
  | "processing"
  | "completed"
  | "failed";

export type RecognitionPageView = Omit<UploadedMenuImage, "status"> & {
  attempts: number;
  fileName: string;
  status: RecognitionStatus;
  history: RecognitionStatus[];
};

export interface RecognitionProgressListProps {
  pages: RecognitionPageView[];
  uploadedCount: number;
  totalCount: number;
  reviewReady: boolean;
  reviewHref?: string;
}

export const recognitionStatusCopy = {
  queued: "等待辨識",
  processing: "辨識中",
  completed: "已完成",
  failed: "辨識失敗，可重新上傳",
} satisfies Record<RecognitionPageView["status"], string>;

const statusIcons: Record<RecognitionStatus, string> = {
  queued: "○",
  processing: "◌",
  completed: "✓",
  failed: "!",
};

export function RecognitionProgressList({
  pages,
  uploadedCount,
  totalCount,
  reviewReady,
  reviewHref,
}: RecognitionProgressListProps) {
  if (pages.length === 0 && totalCount === 0) return null;

  return (
    <section className="recognition-progress" role="region" aria-label="菜單辨識進度">
      <div className="recognition-progress-summary">
        <label htmlFor="recognition-upload-progress">
          已上傳 {uploadedCount} / {totalCount} 張
        </label>
        <progress
          id="recognition-upload-progress"
          max={totalCount}
          value={uploadedCount}
          aria-valuenow={uploadedCount}
          aria-valuemax={totalCount}
        >
          {uploadedCount} / {totalCount}
        </progress>
      </div>
      {pages.length > 0 ? (
        <ol className="recognition-progress-list">
          {[...pages]
            .sort((left, right) => left.position - right.position)
            .map((page) => (
              <li
                key={page.imageId}
                data-testid={`recognition-page-${page.position + 1}`}
                data-status={page.status}
                data-attempt-count={page.attempts}
              >
                <span aria-hidden="true">{statusIcons[page.status]}</span>
                <div>
                  <strong>{`第 ${page.position + 1} 頁${recognitionStatusCopy[page.status]}`}</strong>
                  <span>{page.fileName}</span>
                  <small>{`嘗試 ${page.attempts} 次`}</small>
                </div>
              </li>
            ))}
        </ol>
      ) : null}
      {reviewReady && reviewHref ? (
        <Link className="button button-primary" href={reviewHref}>
          開始校對菜單
        </Link>
      ) : null}
    </section>
  );
}
