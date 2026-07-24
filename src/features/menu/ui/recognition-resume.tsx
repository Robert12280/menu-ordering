"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type {
  HostRecognitionProgress,
  HostRecognitionStatus,
} from "../server/recognition-progress";

const STATUS_LABELS: Record<HostRecognitionStatus, string> = {
  queued: "等待中",
  processing: "處理中",
  completed: "已完成",
  failed: "失敗",
};

const ROOM_STATUSES = new Set([
  "draft",
  "recognizing",
  "reviewing",
  "open",
  "locked",
  "expired",
]);

function isActive(status: HostRecognitionProgress["roomStatus"]) {
  return status === "draft" || status === "recognizing";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isProgress(
  value: unknown,
  expectedRoomId: string,
): value is HostRecognitionProgress {
  if (
    !isRecord(value) ||
    value.roomId !== expectedRoomId ||
    typeof value.roomStatus !== "string" ||
    !ROOM_STATUSES.has(value.roomStatus) ||
    !Array.isArray(value.pages) ||
    typeof value.allTerminal !== "boolean" ||
    typeof value.reviewReady !== "boolean"
  ) {
    return false;
  }

  return value.pages.every(
    (page) =>
      isRecord(page) &&
      typeof page.imageId === "string" &&
      typeof page.jobId === "string" &&
      Number.isInteger(page.position) &&
      (page.position as number) >= 0 &&
      typeof page.status === "string" &&
      Object.hasOwn(STATUS_LABELS, page.status) &&
      Number.isInteger(page.attempts) &&
      (page.attempts as number) >= 0,
  );
}

export function RecognitionResume({
  initialProgress,
}: {
  initialProgress: HostRecognitionProgress;
}) {
  const { refresh, replace } = useRouter();
  const [progress, setProgress] = useState(initialProgress);
  const [updateFailed, setUpdateFailed] = useState(false);

  useEffect(() => {
    if (!isActive(initialProgress.roomStatus)) return;

    let cancelled = false;
    let requestGeneration = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const clearTimer = () => {
      if (timer !== undefined) {
        clearTimeout(timer);
        timer = undefined;
      }
    };

    const schedule = (delay: number) => {
      if (cancelled || document.hidden) return;
      clearTimer();
      timer = setTimeout(() => {
        timer = undefined;
        void poll(delay);
      }, delay);
    };

    const poll = async (retryDelay: number) => {
      if (cancelled || document.hidden) return;
      const generation = ++requestGeneration;

      try {
        const response = await fetch(
          `/api/rooms/${initialProgress.roomId}/recognition`,
        );
        if (response.status === 404) {
          if (cancelled || generation !== requestGeneration) return;
          clearTimer();
          refresh();
          return;
        }
        if (!response.ok) throw new Error("progress_failed");
        const next: unknown = await response.json();
        if (cancelled || generation !== requestGeneration) return;
        if (!isProgress(next, initialProgress.roomId)) {
          throw new Error("invalid_progress");
        }

        setProgress(next);
        setUpdateFailed(false);
        if (next.roomStatus === "open" || next.roomStatus === "locked") {
          replace(`/rooms/${initialProgress.roomId}`);
        } else if (next.roomStatus === "expired") {
          clearTimer();
          refresh();
        } else if (isActive(next.roomStatus)) {
          schedule(500);
        }
      } catch {
        if (cancelled || generation !== requestGeneration) return;
        setUpdateFailed(true);
        schedule(Math.min(retryDelay * 2, 2_000));
      }
    };

    const onVisibilityChange = () => {
      clearTimer();
      if (document.hidden) {
        requestGeneration += 1;
      } else {
        void poll(500);
      }
    };

    document.addEventListener("visibilitychange", onVisibilityChange);
    if (!document.hidden) schedule(500);

    return () => {
      cancelled = true;
      requestGeneration += 1;
      clearTimer();
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [initialProgress.roomId, initialProgress.roomStatus, refresh, replace]);

  if (progress.pages.length === 0) {
    return (
      <div className="recognition-resume">
        {updateFailed ? (
          <p role="alert">進度暫時無法更新，將自動重試。</p>
        ) : null}
        <p>這個房間沒有可恢復的辨識工作。</p>
        <Link className="primary-action" href="/rooms/new">
          重新建立房間
        </Link>
      </div>
    );
  }

  return (
    <section
      className="recognition-resume"
      aria-label="菜單辨識進度"
      aria-live="polite"
    >
      {updateFailed ? (
        <p role="alert">進度暫時無法更新，將自動重試。</p>
      ) : null}
      <ol>
        {progress.pages.map((page) => (
          <li
            key={page.imageId}
            data-testid={`recognition-page-${page.position + 1}`}
            data-status={page.status}
            data-attempt-count={page.attempts}
          >
            <strong>第 {page.position + 1} 頁</strong>
            <span>{STATUS_LABELS[page.status]}</span>
            <span>嘗試 {page.attempts} 次</span>
          </li>
        ))}
      </ol>
      {progress.roomStatus === "reviewing" && progress.reviewReady ? (
        <Link
          className="primary-action"
          href={`/rooms/${progress.roomId}/review`}
        >
          檢查辨識結果
        </Link>
      ) : null}
    </section>
  );
}
