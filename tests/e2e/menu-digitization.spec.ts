import { expect, test } from "@playwright/test";
import { waitForRecognitionCompletion } from "../support/recognition-progress-wait";
import { mockMenuImages } from "./fixtures/mock-recognition";

test.setTimeout(120_000);

test("host digitizes two menu pages, repairs the draft, and reloads the open snapshot", async ({
  page,
}) => {
  const journeyStartedAt = Date.now();
  page.on("response", async (response) => {
    const request = response.request();
    const pathname = new URL(response.url()).pathname;
    if (!/^\/api\/rooms\/[^/]+\/images$/u.test(pathname)) return;

    let action = "unknown";
    try {
      const candidate = Reflect.get(request.postDataJSON(), "action");
      if (
        candidate === "prepare" ||
        candidate === "confirm" ||
        candidate === "abort"
      ) {
        action = candidate;
      }
    } catch {
      // Diagnostics intentionally classify only the action, never the body.
    }
    let errorCode = "";
    if (response.status() >= 400) {
      try {
        const body = (await response.json()) as unknown;
        const candidate = Reflect.get(
          Reflect.get(body as object, "error") as object,
          "code",
        );
        if (typeof candidate === "string" && /^[a-z0-9_]+$/u.test(candidate)) {
          errorCode = ` code=${candidate}`;
        }
      } catch {
        errorCode = " code=unavailable";
      }
    }
    console.log(
      `Host E2E images ${action} response ${response.status()}${errorCode} at ${Date.now() - journeyStartedAt}ms`,
    );
  });

  await page.goto("/");
  await page.getByRole("link", { name: "建立點餐房" }).click();

  const fileInput = page.getByLabel("選擇菜單圖片");
  await expect(fileInput).toBeEnabled();
  await fileInput.setInputFiles(await mockMenuImages(page));
  await page.getByRole("button", { name: "建立房間並上傳" }).click();

  const progress = page.getByRole("region", { name: "菜單辨識進度" });
  const pageOne = progress.getByTestId("recognition-page-1");
  const pageTwo = progress.getByTestId("recognition-page-2");

  await expect(pageOne).toHaveAttribute(
    "data-status",
    /^(queued|processing|completed)$/u,
    { timeout: 30_000 },
  );
  await expect(pageTwo).toHaveAttribute(
    "data-status",
    /^(queued|processing|completed)$/u,
    { timeout: 30_000 },
  );
  await Promise.all(
    [pageOne, pageTwo].map((pageProgress, index) =>
      waitForRecognitionCompletion({
        pageNumber: index + 1,
        timeoutMs: 60_000,
        read: async () => {
          const [status, attemptCount] = await Promise.all([
            pageProgress.getAttribute("data-status"),
            pageProgress.getAttribute("data-attempt-count"),
          ]);
          return { status, attemptCount };
        },
      }),
    ),
  );

  await progress.getByRole("link", { name: "開始校對菜單" }).click();
  await expect(page).toHaveURL(/\/rooms\/[0-9a-f-]+\/review$/u, {
    timeout: 30_000,
  });
  await expect(
    page.getByRole("heading", { name: "檢查並發布菜單" }),
  ).toBeVisible({ timeout: 30_000 });

  await page.getByLabel("品項 1 價格（TWD 整數）").fill("55");
  await page
    .getByRole("checkbox", { name: /已處理：.*找不到.*價格/u })
    .check();

  await page
    .getByRole("button", { name: "在木瓜牛奶新增選項群組" })
    .click();
  await page.getByLabel("選項群組 1 名稱").fill("大小");
  await page.getByLabel("選項群組 1 最少選擇").fill("1");
  await page.getByRole("button", { name: "在大小新增選項" }).click();
  await page.getByLabel("選項 1 名稱").fill("大杯");
  await page.getByLabel("選項 1 加價（TWD 整數）").fill("10");

  const saveResponsePromise = page.waitForResponse(
    (response) =>
      response.request().method() === "PUT" &&
      /\/api\/rooms\/[0-9a-f-]+\/menu$/u.test(response.url()),
    { timeout: 30_000 },
  );
  const publishResponsePromise = page.waitForResponse(
    (response) =>
      response.request().method() === "POST" &&
      /\/api\/rooms\/[0-9a-f-]+\/publish$/u.test(response.url()),
    { timeout: 30_000 },
  );
  const mutationStartedAt = Date.now();
  await page.getByRole("button", { name: "發布菜單" }).click();
  const saveResponse = await saveResponsePromise;
  console.log(
    `Host E2E save response ${saveResponse.status()} in ${Date.now() - mutationStartedAt}ms`,
  );
  expect(saveResponse.status()).toBe(200);
  const publishResponse = await publishResponsePromise;
  console.log(
    `Host E2E publish response ${publishResponse.status()} in ${Date.now() - mutationStartedAt}ms`,
  );
  expect(publishResponse.status()).toBe(200);

  await expect(page.getByRole("status")).toContainText("已發布", {
    timeout: 30_000,
  });
  await expect(page.getByLabel("邀請連結")).toHaveValue(
    /\/join\/[0-9a-f]{32}$/u,
    { timeout: 30_000 },
  );
  await expect(
    page.getByRole("img", { name: /房間.*邀請 QR code/iu }),
  ).toBeVisible({ timeout: 30_000 });

  const roomUrl = page.url();
  await page.reload();

  await expect(page).toHaveURL(roomUrl);
  await expect(page.getByRole("status")).toContainText("已發布", {
    timeout: 30_000,
  });
  await expect(page.getByLabel("品項 1 價格（TWD 整數）")).toHaveValue("55");
  await expect(page.getByLabel("選項群組 1 名稱")).toHaveValue("大小");
  await expect(page.getByLabel("選項群組 1 最少選擇")).toHaveValue("1");
  await expect(page.getByLabel("選項 1 名稱")).toHaveValue("大杯");
  await expect(page.getByLabel("邀請連結")).toBeVisible();
});
