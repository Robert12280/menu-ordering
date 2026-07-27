"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { getBrowserSupabaseClient } from "@/lib/supabase/browser";
import { Button } from "@/ui/button";
import { normalizeImage } from "../browser/normalize-image";
import {
  ImagePolicyError,
  MAX_IMAGES_PER_ROOM,
  validateSourceImage,
} from "../domain/image-policy";
import { MenuImageList, type SelectedMenuImageView } from "./menu-image-list";
import {
  RecognitionProgressList,
  type RecognitionPageView,
  type RecognitionStatus,
} from "./recognition-progress-list";

interface RoomResponse {
  roomId: string;
}

interface PreparedMenuImageUpload {
  imageId: string;
  signedUpload: { path: string; token: string };
}

export interface UploadedMenuImage {
  imageId: string;
  jobId: string;
  position: number;
  status: "queued";
}

interface RecognitionProgressResponse {
  pages: Array<{
    imageId: string;
    jobId: string;
    position: number;
    status: RecognitionStatus;
    attempts: number;
  }>;
  allTerminal: boolean;
  reviewReady: boolean;
}

async function readSuccessfulJson<T>(response: Response): Promise<T> {
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as {
      error?: { code?: string };
    } | null;
    if (body?.error?.code === "room_image_limit") {
      throw new Error("每個房間最多上傳 8 張圖片");
    }
    throw new Error("上傳失敗，請稍後再試");
  }
  return (await response.json()) as T;
}

function messageFor(error: ImagePolicyError): string {
  if (error.code === "source_too_large") {
    return "每張原始圖片不得超過 20 MB";
  }
  if (error.code === "room_image_limit") {
    return "每個房間最多上傳 8 張圖片";
  }
  return "只支援 JPEG、PNG、WebP、HEIC 或 HEIF 圖片";
}

function subscribeToHydration() {
  return () => undefined;
}

function hydratedClientSnapshot() {
  return true;
}

function hydratedServerSnapshot() {
  return false;
}

export function MenuUploadForm() {
  const isHydrated = useSyncExternalStore(
    subscribeToHydration,
    hydratedClientSnapshot,
    hydratedServerSnapshot,
  );
  const [images, setImages] = useState<SelectedMenuImageView[]>([]);
  const [errorMessage, setErrorMessage] = useState<string>();
  const [isUploading, setIsUploading] = useState(false);
  const [uploadedCount, setUploadedCount] = useState(0);
  const [roomId, setRoomId] = useState<string>();
  const [uploadedPages, setUploadedPages] = useState<RecognitionPageView[]>([]);
  const [reviewReady, setReviewReady] = useState(false);
  const imagesRef = useRef(images);
  const roomIdRef = useRef<string | undefined>(undefined);
  const pollTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  const pollProgressRef = useRef<
    (targetRoomId: string, retryDelay: number) => Promise<void>
  >(async () => undefined);
  const mountedRef = useRef(false);

  useEffect(() => {
    imagesRef.current = images;
  }, [images]);

  useEffect(
    () => () => {
      for (const image of imagesRef.current) {
        URL.revokeObjectURL(image.previewUrl);
      }
    },
    [],
  );

  function selectFiles(files: FileList | null) {
    if (!files) return;

    const accepted: SelectedMenuImageView[] = [];
    let nextError: string | undefined;

    for (const file of Array.from(files)) {
      if (images.length + accepted.length >= MAX_IMAGES_PER_ROOM) {
        nextError = "每個房間最多上傳 8 張圖片";
        break;
      }

      try {
        validateSourceImage(file);
        accepted.push({
          id: crypto.randomUUID(),
          file,
          previewUrl: URL.createObjectURL(file),
        });
      } catch (error) {
        nextError =
          error instanceof ImagePolicyError
            ? messageFor(error)
            : "無法讀取圖片";
        break;
      }
    }

    setImages((current) => [...current, ...accepted]);
    setErrorMessage(nextError);
  }

  function move(index: number, offset: -1 | 1) {
    setImages((current) => {
      const destination = index + offset;
      if (destination < 0 || destination >= current.length) return current;
      const next = [...current];
      [next[index], next[destination]] = [next[destination], next[index]];
      return next;
    });
  }

  function remove(id: string) {
    setImages((current) => {
      const removed = current.find((image) => image.id === id);
      if (removed) URL.revokeObjectURL(removed.previewUrl);
      return current.filter((image) => image.id !== id);
    });
    setErrorMessage(undefined);
  }

  const scheduleProgressPoll = useCallback(
    (targetRoomId: string, delay: number) => {
      if (!mountedRef.current || document.hidden) return;
      if (pollTimerRef.current) clearTimeout(pollTimerRef.current);
      pollTimerRef.current = setTimeout(() => {
        void pollProgressRef.current(targetRoomId, Math.max(delay, 250));
      }, delay);
    },
    [],
  );

  const pollProgress = useCallback(
    async (targetRoomId: string, retryDelay: number) => {
      if (!mountedRef.current || document.hidden) return;
      try {
        const response = await fetch(`/api/rooms/${targetRoomId}/recognition`);
        if (!response.ok) throw new Error("progress_failed");
        const progress =
          (await response.json()) as RecognitionProgressResponse;
        if (!mountedRef.current || roomIdRef.current !== targetRoomId) return;
        setUploadedPages((current) =>
          progress.pages.map((page) => {
            const previous = current.find(
              (candidate) => candidate.imageId === page.imageId,
            );
            const history = previous?.history ?? [];
            return {
              imageId: page.imageId,
              jobId: page.jobId,
              position: page.position,
              attempts: page.attempts,
              fileName: previous?.fileName ?? `第 ${page.position + 1} 頁`,
              status: page.status,
              history: history.includes(page.status)
                ? history
                : [...history, page.status],
            };
          }),
        );
        setReviewReady(progress.reviewReady);
        if (!progress.allTerminal) {
          scheduleProgressPoll(targetRoomId, 500);
        }
      } catch {
        scheduleProgressPoll(targetRoomId, Math.min(retryDelay * 2, 2_000));
      }
    },
    [scheduleProgressPoll],
  );

  useEffect(() => {
    pollProgressRef.current = pollProgress;
  }, [pollProgress]);

  useEffect(() => {
    mountedRef.current = true;
    const resumeWhenVisible = () => {
      if (!document.hidden && roomIdRef.current) {
        scheduleProgressPoll(roomIdRef.current, 0);
      }
    };
    document.addEventListener("visibilitychange", resumeWhenVisible);
    return () => {
      mountedRef.current = false;
      document.removeEventListener("visibilitychange", resumeWhenVisible);
      if (pollTimerRef.current) clearTimeout(pollTimerRef.current);
    };
  }, [scheduleProgressPoll]);

  async function uploadImages() {
    if (images.length === 0 || isUploading) return;

    setIsUploading(true);
    setErrorMessage(undefined);
    setUploadedCount(0);

    try {
      const roomResponse = await fetch("/api/rooms", {
        method: "POST",
        headers: { "content-type": "application/json" },
      });
      const room = await readSuccessfulJson<RoomResponse>(roomResponse);
      setRoomId(room.roomId);
      roomIdRef.current = room.roomId;
      setUploadedPages([]);
      setReviewReady(false);
      const supabase = getBrowserSupabaseClient();
      let completed = 0;

      for (const image of images) {
        const normalized = await normalizeImage(image.file);
        const reservationResponse = await fetch(
          `/api/rooms/${room.roomId}/images`,
          {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              action: "prepare",
              sourceMimeType: image.file.type,
              sourceByteSize: image.file.size,
              mimeType: normalized.mimeType,
              byteSize: normalized.blob.size,
              width: normalized.width,
              height: normalized.height,
            }),
          },
        );
        const prepared =
          await readSuccessfulJson<PreparedMenuImageUpload>(
            reservationResponse,
          );
        const { error } = await supabase.storage
          .from("menu-images")
          .uploadToSignedUrl(
            prepared.signedUpload.path,
            prepared.signedUpload.token,
            normalized.blob,
            { contentType: normalized.mimeType },
        );

        if (error) {
          try {
            await fetch(`/api/rooms/${room.roomId}/images`, {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({
                action: "abort",
                imageId: prepared.imageId,
              }),
            });
          } catch {
            // The original transport failure remains the actionable UI error.
          }
          throw new Error("圖片傳輸失敗，請稍後再試");
        }

        const confirmationResponse = await fetch(
          `/api/rooms/${room.roomId}/images`,
          {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              action: "confirm",
              imageId: prepared.imageId,
              mimeType: normalized.mimeType,
              byteSize: normalized.blob.size,
              width: normalized.width,
              height: normalized.height,
            }),
          },
        );
        const uploaded =
          await readSuccessfulJson<UploadedMenuImage>(confirmationResponse);
        setUploadedPages((current) => [
          ...current,
          {
            ...uploaded,
            attempts: 0,
            fileName: image.file.name,
            history: [uploaded.status],
          },
        ]);

        completed += 1;
        setUploadedCount(completed);
      }
      scheduleProgressPoll(room.roomId, 250);
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : "上傳失敗，請稍後再試",
      );
    } finally {
      setIsUploading(false);
    }
  }

  return (
    <form
      className="menu-upload-form"
      onSubmit={(event) => {
        event.preventDefault();
        void uploadImages();
      }}
    >
      <label htmlFor="menu-images">選擇菜單圖片</label>
      <input
        id="menu-images"
        type="file"
        accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif"
        multiple
        disabled={!isHydrated || isUploading}
        onChange={(event) => {
          selectFiles(event.currentTarget.files);
          event.currentTarget.value = "";
        }}
      />

      {errorMessage ? <p role="alert">{errorMessage}</p> : null}

      <MenuImageList
        images={images}
        disabled={isUploading}
        onMove={move}
        onRemove={remove}
      />

      <Button type="submit" pending={isUploading} disabled={images.length === 0}>
        建立房間並上傳
      </Button>

      {uploadedCount > 0 ? (
        <p role="status">{uploadedCount} 張圖片已排入辨識</p>
      ) : null}

      <RecognitionProgressList
        pages={uploadedPages}
        uploadedCount={uploadedCount}
        totalCount={images.length}
        reviewReady={reviewReady}
        reviewHref={roomId ? `/rooms/${roomId}/review` : undefined}
      />
    </form>
  );
}
