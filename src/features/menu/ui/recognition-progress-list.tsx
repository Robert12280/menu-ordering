import Link from "next/link";
import {
  CheckCircle,
  CircleNotch,
  Clock,
  WarningCircle,
} from "@phosphor-icons/react/ssr";
import type {
  RecognitionPageView,
  RecognitionStatus,
} from "./recognition-progress-model";

export type {
  RecognitionPageView,
  RecognitionStatus,
} from "./recognition-progress-model";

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

const statusIcons = {
  queued: Clock,
  processing: CircleNotch,
  completed: CheckCircle,
  failed: WarningCircle,
} satisfies Record<RecognitionStatus, typeof Clock>;

export function RecognitionProgressList({
  pages,
  uploadedCount,
  totalCount,
  reviewReady,
  reviewHref,
}: RecognitionProgressListProps) {
  if (pages.length === 0 && totalCount === 0) return null;
  const completedCount = pages.filter(
    (page) => page.status === "completed",
  ).length;
  const reviewStatus =
    reviewReady && reviewHref
      ? "可以開始校對菜單"
      : "辨識完成後即可開始校對菜單";

  return (
    <section className="recognition-progress" role="region" aria-label="菜單辨識進度">
      <p
        className="visually-hidden"
        role="status"
        aria-live="polite"
        aria-atomic="true"
      >
        {`已完成 ${completedCount} / ${totalCount} 頁辨識，${uploadedCount} / ${totalCount} 張圖片已排入辨識，${reviewStatus}`}
      </p>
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
            .map((page) => {
              const StatusIcon = statusIcons[page.status];
              return (
                <li
                  key={page.imageId}
                  data-testid={`recognition-page-${page.position + 1}`}
                  data-status={page.status}
                  data-attempt-count={page.attempts}
                >
                  <StatusIcon aria-hidden="true" size={22} weight="bold" />
                  <div>
                    <strong>{`第 ${page.position + 1} 頁${recognitionStatusCopy[page.status]}`}</strong>
                    <span>{page.fileName}</span>
                    <small>{`嘗試 ${page.attempts} 次`}</small>
                  </div>
                </li>
              );
            })}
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
