import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { RecognitionProgressList } from "./recognition-progress-list";

it("顯示頁面辨識進度與可開始校對的連結", () => {
  render(
    <RecognitionProgressList
      pages={[
        {
          imageId: "image-1",
          jobId: "job-1",
          position: 0,
          attempts: 1,
          fileName: "正面.png",
          status: "completed",
          history: ["queued", "processing", "completed"],
        },
      ]}
      uploadedCount={1}
      totalCount={1}
      reviewReady
      reviewHref="/rooms/room-1/review"
    />,
  );

  expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "1");
  expect(screen.getByText("第 1 頁已完成")).toBeVisible();
  expect(screen.getByRole("link", { name: "開始校對菜單" })).toHaveAttribute(
    "href",
    "/rooms/room-1/review",
  );
});
