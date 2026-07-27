import { expect, test, type Locator, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { waitForRecognitionCompletion } from "../support/recognition-progress-wait";
import { mockMenuImages } from "./fixtures/mock-recognition";

test.setTimeout(180_000);

function localSql(statement: string) {
  const apiUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!apiUrl) throw new Error("Local Supabase E2E environment is required");
  const parsed = new URL(apiUrl);
  if (!["127.0.0.1", "localhost", "[::1]"].includes(parsed.hostname)) {
    throw new Error("Acceptance E2E refuses a non-local Supabase URL");
  }
  return execFileSync(
    "docker",
    [
      "exec",
      "-i",
      process.env.SUPABASE_DB_CONTAINER ?? "supabase_db_menu-ordering-mvp",
      "psql",
      "-U",
      "postgres",
      "-d",
      "postgres",
      "-At",
      "-v",
      "ON_ERROR_STOP=1",
      "-c",
      statement,
    ],
    { encoding: "utf8" },
  ).trim();
}

async function tabTo(page: Page, target: Locator, limit = 80) {
  await expect(target).toBeVisible();
  for (let index = 0; index < limit; index += 1) {
    if (await target.evaluate((element) => element === document.activeElement)) return;
    await page.keyboard.press("Tab");
  }
  throw new Error("keyboard_target_not_reached");
}

async function expectNoPageOverflow(page: Page) {
  const sizes = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(sizes.scrollWidth).toBeLessThanOrEqual(sizes.clientWidth);
}

async function expectMinimumTarget(locator: Locator) {
  const box = await locator.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.width).toBeGreaterThanOrEqual(44);
  expect(box!.height).toBeGreaterThanOrEqual(44);
}

async function expectContentAboveBar(content: Locator, bar: Locator) {
  await content.scrollIntoViewIfNeeded();
  await expect(content).toBeInViewport();
  const [contentBox, barBox] = await Promise.all([
    content.boundingBox(),
    bar.boundingBox(),
  ]);
  expect(contentBox).not.toBeNull();
  expect(barBox).not.toBeNull();
  expect(contentBox!.y + contentBox!.height).toBeLessThanOrEqual(barBox!.y);
}

function cssDurationMs(value: string) {
  return Math.max(
    ...value.split(",").map((duration) => {
      const normalized = duration.trim();
      return normalized.endsWith("ms")
        ? Number.parseFloat(normalized)
        : Number.parseFloat(normalized) * 1_000;
    }),
  );
}

function parseRgb(value: string) {
  const channels = value.match(/[\d.]+/gu)?.map(Number);
  if (!channels || channels.length < 3) {
    throw new Error(`unsupported_css_color:${value}`);
  }
  return channels.slice(0, 3).map((channel) => channel / 255);
}

function contrastRatio(foreground: string, background: string) {
  const luminance = (value: string) => {
    const [red, green, blue] = parseRgb(value).map((channel) =>
      channel <= 0.04045
        ? channel / 12.92
        : ((channel + 0.055) / 1.055) ** 2.4,
    );
    return 0.2126 * red! + 0.7152 * green! + 0.0722 * blue!;
  };
  const foregroundLuminance = luminance(foreground);
  const backgroundLuminance = luminance(background);
  return (
    (Math.max(foregroundLuminance, backgroundLuminance) + 0.05) /
    (Math.min(foregroundLuminance, backgroundLuminance) + 0.05)
  );
}

async function expectReadableSurface(locator: Locator) {
  const colors = await locator.evaluate((element) => {
    const style = getComputedStyle(element);
    return {
      foreground: style.color,
      background: style.backgroundColor,
    };
  });
  expect(
    contrastRatio(colors.foreground, colors.background),
    `${colors.foreground} on ${colors.background}`,
  ).toBeGreaterThanOrEqual(4.5);
}

async function expectControlBorder(locator: Locator) {
  const colors = await locator.evaluate((element) => {
    const style = getComputedStyle(element);
    return {
      border: style.borderTopColor,
      background: style.backgroundColor,
    };
  });
  expect(
    contrastRatio(colors.border, colors.background),
    `${colors.border} border on ${colors.background}`,
  ).toBeGreaterThanOrEqual(3);
}

test("control border token maintains 3:1 contrast in light and dark themes", async ({
  page,
}) => {
  await page.goto("/");

  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    const colors = await page.evaluate(() => {
      const style = getComputedStyle(document.documentElement);
      const resolveColor = (value: string) => {
        const probe = document.createElement("span");
        probe.style.backgroundColor = value;
        document.body.append(probe);
        const resolved = getComputedStyle(probe).backgroundColor;
        probe.remove();
        return resolved;
      };
      const controlBorder = style
        .getPropertyValue("--color-control-border")
        .trim();
      const surface = style.getPropertyValue("--color-surface").trim();
      return {
        controlBorder: resolveColor(controlBorder),
        controlBorderDefined: controlBorder.length > 0,
        surface: resolveColor(surface),
      };
    });
    expect(colors.controlBorderDefined).toBe(true);
    expect(
      contrastRatio(colors.controlBorder, colors.surface),
      `${colorScheme}: ${colors.controlBorder} on ${colors.surface}`,
    ).toBeGreaterThanOrEqual(3);
  }
});

test.describe("adaptive theme and motion preferences", () => {
  test.use({ colorScheme: "dark" });

  test("home exposes dark color scheme, reduced motion, and visible keyboard focus", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");

    await expect(page.locator("html")).toHaveCSS("color-scheme", "dark");
    expect(
      await page.evaluate(
        () => window.matchMedia("(prefers-reduced-motion: reduce)").matches,
      ),
    ).toBe(true);
    const motionStyles = await page
      .getByRole("link", { name: "建立點餐房" })
      .evaluate((element) => {
        const style = getComputedStyle(element);
        return {
          animationDuration: style.animationDuration,
          transitionDuration: style.transitionDuration,
        };
      });
    for (const duration of [
      motionStyles.animationDuration,
      motionStyles.transitionDuration,
    ]) {
      expect(cssDurationMs(duration)).toBeGreaterThan(0);
      expect(cssDurationMs(duration)).toBeLessThanOrEqual(0.01);
    }
    await page.keyboard.press("Tab");
    await expect(page.locator(":focus-visible")).toBeVisible();
    await expectNoPageOverflow(page);
  });
});

test("keyboard-only host journey remains accessible from upload through lock", async ({
  page,
}) => {
  const imageResponses: string[] = [];
  page.on("response", async (response) => {
    const request = response.request();
    if (!/^\/api\/rooms\/[^/]+\/images$/u.test(new URL(response.url()).pathname)) {
      return;
    }
    let action = "unknown";
    let errorCode = "";
    try {
      const candidate = Reflect.get(request.postDataJSON(), "action");
      if (candidate === "prepare" || candidate === "confirm" || candidate === "abort") {
        action = candidate;
      }
    } catch {
      // Diagnostics intentionally never copy the request body.
    }
    if (response.status() >= 400) {
      try {
        const body = (await response.json()) as unknown;
        const candidate = Reflect.get(
          Reflect.get(body as object, "error") as object,
          "code",
        );
        if (typeof candidate === "string" && /^[a-z0-9_]+$/u.test(candidate)) {
          errorCode = `:${candidate}`;
        }
      } catch {
        errorCode = ":unavailable";
      }
    }
    const diagnostic = `${action}:${response.status()}${errorCode}`;
    imageResponses.push(diagnostic);
    console.log(`Acceptance image response ${diagnostic}`);
  });

  await page.setViewportSize({ width: 375, height: 812 });
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/");
  const ownedRoomId = await page.evaluate(async () => {
    const response = await fetch("/api/rooms", {
      method: "POST",
      headers: { "content-type": "application/json" },
    });
    const body = (await response.json()) as { roomId: string };
    return body.roomId;
  });
  await page.reload();
  const ownedRoomCard = page
    .getByRole("region", { name: "最近的點餐房" })
    .locator("li")
    .filter({ has: page.locator(`a[href="/rooms/${ownedRoomId}/resume"]`) })
    .first();
  await expect(ownedRoomCard).toBeVisible();
  await expectReadableSurface(ownedRoomCard);

  const privacyLink = page.getByRole("link", { name: "隱私說明" });
  await expect(privacyLink).toHaveAttribute("href", "/privacy");
  await expect(privacyLink).toHaveAccessibleName("隱私說明");
  await expectMinimumTarget(privacyLink);
  await expectNoPageOverflow(page);

  await page.goto("/join");
  await expect(page.getByRole("heading", { name: "輸入房間代碼" })).toBeVisible();
  await expectNoPageOverflow(page);
  await page.goto("/");

  const uploadLink = page.getByRole("link", { name: "建立點餐房" });
  await expect(uploadLink).toHaveAccessibleName("建立點餐房");
  await expectMinimumTarget(uploadLink);
  await tabTo(page, uploadLink);
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/rooms\/new$/u);
  await expect(
    page.getByRole("heading", { name: "上傳菜單照片" }),
  ).toBeVisible();
  await expectNoPageOverflow(page);

  const fileInput = page.getByLabel("選擇菜單圖片");
  await expect(fileInput).toHaveAccessibleName("選擇菜單圖片");
  await expectMinimumTarget(fileInput);
  await fileInput.setInputFiles(await mockMenuImages(page));
  const uploadButton = page.getByRole("button", { name: "建立房間並上傳" });
  await expect(uploadButton).toHaveAccessibleName("建立房間並上傳");
  await expectMinimumTarget(uploadButton);
  await tabTo(page, uploadButton);
  await page.keyboard.press("Enter");

  const progress = page.getByRole("region", { name: "菜單辨識進度" });
  const progressStatus = progress.getByRole("status");
  await expect(progressStatus).toHaveCount(1);
  await expect(progressStatus).toHaveAttribute("aria-live", "polite");
  await expect(progressStatus).toHaveAttribute("aria-atomic", "true");
  const uploadError = page.locator("form.menu-upload-form").getByRole("alert");
  const firstRecognitionPage = progress.getByTestId("recognition-page-1");
  const uploadOutcome = await Promise.race([
    firstRecognitionPage.waitFor({ state: "visible" }).then(() => "progress"),
    uploadError.waitFor({ state: "visible" }).then(() => "error"),
  ]);
  expect(
    uploadOutcome,
    `upload failed (${imageResponses.join(",") || "no image response"})`,
  ).toBe("progress");
  const pages = [1, 2].map((position) =>
    progress.getByTestId(`recognition-page-${position}`),
  );
  await Promise.all(
    pages.map((pageProgress, index) =>
      waitForRecognitionCompletion({
        pageNumber: index + 1,
        timeoutMs: 60_000,
        read: async () => ({
          status: await pageProgress.getAttribute("data-status"),
          attemptCount: await pageProgress.getAttribute("data-attempt-count"),
        }),
      }),
    ),
  );

  const reviewLink = progress.getByRole("link", { name: "開始校對菜單" });
  await expect(reviewLink).toHaveAccessibleName("開始校對菜單");
  await expectMinimumTarget(reviewLink);
  await tabTo(page, reviewLink);
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("heading", { name: "檢查並發布菜單" }),
  ).toBeVisible({ timeout: 30_000 });
  await expectNoPageOverflow(page);
  const contentTab = page.getByRole("tab", { name: "菜單編輯" });
  const contentPanel = page.getByRole("tabpanel", { name: "菜單編輯" });
  await expect(contentTab).toHaveAttribute("id", "menu-review-tab-content");
  await expect(contentTab).toHaveAttribute(
    "aria-controls",
    "menu-review-panel-content",
  );
  await expect(contentPanel).toHaveAttribute("id", "menu-review-panel-content");
  await expect(contentPanel).toHaveAttribute(
    "aria-labelledby",
    "menu-review-tab-content",
  );

  await page.setViewportSize({ width: 1024, height: 900 });
  await expect(
    page.getByRole("tablist", { name: "菜單檢視" }),
  ).toBeHidden();
  await expect(page.getByRole("tabpanel")).toHaveCount(0);
  await expect(page.getByRole("region", { name: "原始圖片" })).toBeVisible();
  await expect(page.getByRole("region", { name: "菜單編輯" })).toBeVisible();
  await page.setViewportSize({ width: 375, height: 812 });
  await expect(page.getByRole("tablist", { name: "菜單檢視" })).toBeVisible();

  const lastReviewItem = page.locator(".menu-editor-items > li").last();
  const reviewActions = page.getByRole("complementary", {
    name: "儲存與發布",
  });
  await expect(reviewActions).toHaveCSS("position", "sticky");
  await expectContentAboveBar(lastReviewItem, reviewActions);
  expect(
    await reviewActions.evaluate((element) =>
      Number.parseFloat(getComputedStyle(element).paddingBottom),
    ),
  ).toBeGreaterThanOrEqual(12);

  const price = page.getByLabel("品項 1 價格（TWD 整數）");
  await expectReadableSurface(page.locator(".menu-editor-fields"));
  await expectReadableSurface(page.locator(".menu-editor-category").first());
  await expectReadableSurface(page.locator(".menu-item-editor").first());
  await expectControlBorder(price);
  await expect(price).toHaveAccessibleName("品項 1 價格（TWD 整數）");
  await expectMinimumTarget(price);
  await tabTo(page, price);
  await page.keyboard.press("ControlOrMeta+A");
  await page.keyboard.type("55");
  const warning = page.getByRole("checkbox", {
    name: /已處理：.*找不到.*價格/u,
  });
  await expect(warning).toHaveAccessibleName(/已處理：.*找不到.*價格/u);
  await expectMinimumTarget(warning.locator(".."));
  await tabTo(page, warning);
  await page.keyboard.press("Space");

  const publish = page.getByRole("button", { name: "發布菜單" });
  await expect(publish).toHaveAccessibleName("發布菜單");
  await expectMinimumTarget(publish);
  await tabTo(page, publish);
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("img", { name: /房間.*邀請 QR code/iu }),
  ).toBeVisible({ timeout: 30_000 });
  await expectNoPageOverflow(page);

  const enterRoom = page.getByRole("button", { name: "前往房間" });
  await expect(enterRoom).toHaveAccessibleName("前往房間");
  await expectMinimumTarget(enterRoom);
  await tabTo(page, enterRoom);
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "點餐房" })).toBeVisible({
    timeout: 30_000,
  });
  await expectNoPageOverflow(page);

  const lastMenuItem = page.locator(".menu-item-card").last();
  const orderDock = page.getByLabel("我的餐點總計");
  await expectReadableSurface(lastMenuItem);
  await expectReadableSurface(orderDock);
  await expect(orderDock).toHaveCSS("position", "fixed");
  await expectContentAboveBar(lastMenuItem, orderDock);
  expect(
    await orderDock.evaluate((element) =>
      Number.parseFloat(getComputedStyle(element).paddingBottom),
    ),
  ).toBeGreaterThanOrEqual(12);

  const item = page.getByRole("button", { name: /自訂 木瓜牛奶/u });
  await expect(item).toHaveAccessibleName("自訂 木瓜牛奶");
  await expectMinimumTarget(item);
  await tabTo(page, item);
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog", { name: "自訂木瓜牛奶" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(item).toBeFocused();

  await page.keyboard.press("Enter");
  const addOrder = page.getByRole("button", { name: "加入我的點餐" });
  await expect(addOrder).toHaveAccessibleName("加入我的點餐");
  await expectMinimumTarget(addOrder);
  await tabTo(page, addOrder);
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog", { name: "自訂木瓜牛奶" })).toBeHidden();
  await page.getByRole("tab", { name: "我的餐點" }).click();
  const orderLine = page.locator(".order-line").first();
  await expect(orderLine).toBeVisible();
  await expectReadableSurface(orderLine);

  await page.context().setOffline(true);
  await page.evaluate(() => window.dispatchEvent(new Event("offline")));
  const offlineStatus = page.getByRole("status").filter({ hasText: "離線" });
  await expect(offlineStatus).toBeVisible();
  await page.context().setOffline(false);
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect(offlineStatus).toBeHidden({ timeout: 30_000 });
  await expect(page.getByText("同步中", { exact: true })).toHaveCount(0);

  const lock = page.getByRole("button", { name: "結束點餐" });
  await expect(lock).toHaveAccessibleName("結束點餐");
  await expectMinimumTarget(lock);
  await tabTo(page, lock);
  await page.keyboard.press("Enter");
  const confirm = page.getByRole("button", { name: "確認結束" });
  await expect(confirm).toHaveAccessibleName("確認結束");
  await expectMinimumTarget(confirm);
  await tabTo(page, confirm);
  await page.keyboard.press("Enter");
  const summaryHeading = page.getByRole("heading", { name: "點餐結算" });
  await expect(summaryHeading).toBeVisible({
    timeout: 30_000,
  });
  await expect(summaryHeading).toBeFocused();
  await expect(page).toHaveURL(/\/summary$/u);
  await expectNoPageOverflow(page);
});

test("expired room exposes the 410 state without leaking its former contents", async ({
  page,
}) => {
  await page.goto("/");
  const created = await page.evaluate(async () => {
    const response = await fetch("/api/rooms", {
      method: "POST",
      headers: { "content-type": "application/json" },
    });
    return {
      status: response.status,
      body: (await response.json()) as { roomId?: string },
    };
  });
  expect(created.status).toBe(201);
  const roomId = created.body.roomId!;
  localSql(
    `update public.rooms set status = 'expired', expires_at = now() - interval '1 minute' where id = '${roomId}'::uuid;`,
  );

  const apiResponse = await page.request.get(`/api/rooms/${roomId}/snapshot`);
  expect(apiResponse.status()).toBe(410);
  expect(await apiResponse.json()).toEqual({ error: { code: "room_expired" } });

  await page.goto(`/rooms/${roomId}`);
  await expect(page.getByRole("heading", { name: "房間已過期" })).toBeVisible();
  await expect(page.getByText(/菜單、成員與點餐資料已進入清理流程/u)).toBeVisible();
  await expect(page.getByText("木瓜牛奶")).toHaveCount(0);
});
