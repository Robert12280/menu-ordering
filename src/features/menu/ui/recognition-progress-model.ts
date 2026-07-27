export type RecognitionStatus =
  | "queued"
  | "processing"
  | "completed"
  | "failed";

export interface UploadedMenuImageView {
  imageId: string;
  jobId: string;
  position: number;
  status: "queued";
}

export interface RecognitionPageView {
  imageId: string;
  jobId: string;
  position: number;
  attempts: number;
  fileName: string;
  status: RecognitionStatus;
  history: RecognitionStatus[];
}
