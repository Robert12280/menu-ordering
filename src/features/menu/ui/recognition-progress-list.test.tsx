import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { RecognitionProgressList } from "./recognition-progress-list";

it("以單一 atomic live status 播報完成數、總數與可校對狀態", () => {
  const { container } = render(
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
        {
          imageId: "image-2",
          jobId: "job-2",
          position: 1,
          attempts: 1,
          fileName: "背面.png",
          status: "processing",
          history: ["queued", "processing"],
        },
      ]}
      uploadedCount={2}
      totalCount={2}
      reviewReady
      reviewHref="/rooms/room-1/review"
    />,
  );

  expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "2");
  expect(screen.getByText("第 1 頁已完成")).toBeVisible();
  const statuses = screen.getAllByRole("status");
  expect(statuses).toHaveLength(1);
  expect(statuses[0]).toHaveAttribute("aria-live", "polite");
  expect(statuses[0]).toHaveAttribute("aria-atomic", "true");
  expect(statuses[0]).toHaveTextContent(
    "已完成 1 / 2 頁辨識，2 / 2 張圖片已排入辨識，可以開始校對菜單",
  );
  expect(screen.getByRole("link", { name: "開始校對菜單" })).toHaveAttribute(
    "href",
    "/rooms/room-1/review",
  );
  expect(container.querySelectorAll("svg[aria-hidden='true']")).toHaveLength(2);
});
