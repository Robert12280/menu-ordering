import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";

test.setTimeout(120_000);

const CATEGORY_ID = "71000000-0000-4000-8000-000000000001";
const ITEM_ID = "72000000-0000-4000-8000-000000000002";
const GROUP_ID = "73000000-0000-4000-8000-000000000003";
const LARGE_ID = "74000000-0000-4000-8000-000000000004";
const SMALL_ID = "75000000-0000-4000-8000-000000000005";

const menu = {
  category: { id: CATEGORY_ID, name: "飲料" },
  item: {
    id: ITEM_ID,
    name: "紅茶",
    description: "現泡茶飲",
    basePriceTwd: 60,
  },
  group: { id: GROUP_ID, name: "容量", minSelect: 1, maxSelect: 1 },
  options: [
    { id: LARGE_ID, name: "大杯", priceDeltaTwd: 10 },
    { id: SMALL_ID, name: "小杯", priceDeltaTwd: 0 },
  ],
};

function localSql(statement: string) {
  const apiUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!apiUrl) throw new Error("Local Supabase E2E environment is required");
  const parsed = new URL(apiUrl);
  if (!["127.0.0.1", "localhost", "[::1]"].includes(parsed.hostname)) {
    throw new Error("Collaborative E2E refuses a non-local Supabase URL");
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

async function seedPublishedMenu(roomId: string) {
  const snapshot = {
    schemaVersion: 1,
    roomId,
    version: 1,
    status: "open",
    categories: [
      {
        id: CATEGORY_ID,
        name: menu.category.name,
        position: 0,
        items: [
          {
            id: ITEM_ID,
            name: menu.item.name,
            description: menu.item.description,
            basePriceTwd: menu.item.basePriceTwd,
            position: 0,
            optionGroups: [
              {
                id: GROUP_ID,
                name: menu.group.name,
                minSelect: 1,
                maxSelect: 1,
                position: 0,
                options: menu.options.map((option, position) => ({ ...option, position })),
              },
            ],
          },
        ],
      },
    ],
  };
  const snapshotJson = JSON.stringify(snapshot).replaceAll("'", "''");
  return localSql(`
    begin;
    delete from public.rooms
      where id in (select room_id from public.categories where id = '${CATEGORY_ID}');
    update public.rooms set status = 'open' where id = '${roomId}'::uuid;
    insert into public.categories (id, room_id, name, position)
      values ('${CATEGORY_ID}', '${roomId}', '飲料', 0);
    insert into public.menu_items
      (id, room_id, category_id, name, description, base_price_twd, position)
      values ('${ITEM_ID}', '${roomId}', '${CATEGORY_ID}', '紅茶', '現泡茶飲', 60, 0);
    insert into public.option_groups
      (id, room_id, menu_item_id, name, min_select, max_select, position)
      values ('${GROUP_ID}', '${roomId}', '${ITEM_ID}', '容量', 1, 1, 0);
    insert into public.menu_options
      (id, room_id, option_group_id, name, price_delta_twd, position)
      values
        ('${LARGE_ID}', '${roomId}', '${GROUP_ID}', '大杯', 10, 0),
        ('${SMALL_ID}', '${roomId}', '${GROUP_ID}', '小杯', 0, 1);
    insert into public.published_menu_snapshots (room_id, menu_version, snapshot)
      values ('${roomId}', 1, '${snapshotJson}'::jsonb);
    commit;
    select code from public.rooms where id = '${roomId}'::uuid;
  `).split("\n").at(-1)!;
}

async function joinGuest(
  context: BrowserContext,
  roomId: string,
  code: string,
  nickname: string,
) {
  const page = await context.newPage();
  await page.goto("/join");
  await page.getByLabel("房間代碼").fill(code);
  await page.getByLabel("暱稱").fill(nickname);
  await page.getByRole("button", { name: "加入房間" }).click();
  await expect(page.getByText("加入成功，正在前往房間…")).toBeVisible();
  await expect.poll(async () => (await context.cookies()).length).toBeGreaterThan(0);
  await expect(page).toHaveURL(`/rooms/${roomId}`, { timeout: 30_000 });
  await expect(page.getByText(`${nickname}（你）`)).toBeVisible();
  await expect(page.getByText("同步中", { exact: true })).toHaveCount(0);
  return page;
}

async function addOrder(page: Page, optionName: "大杯" | "小杯", quantity: number) {
  await page.getByRole("button", { name: "自訂 紅茶" }).click();
  await page.getByRole("radio", { name: optionName }).check();
  for (let current = 1; current < quantity; current += 1) {
    await page.getByRole("button", { name: "增加數量" }).click();
  }
  await page.getByRole("button", { name: "加入我的點餐" }).click();
  await expect(page.getByRole("dialog", { name: "自訂紅茶" })).toBeHidden();
}

async function expectFinalSummary(page: Page) {
  await expect(page.getByRole("heading", { name: "點餐結算" })).toBeVisible();
  await expect(page.getByText("總計 NT$290")).toBeVisible();

  await page.getByRole("tab", { name: "依品項" }).click();
  const itemPanel = page.getByRole("tabpanel", { name: "依品項" });
  for (const [option, quantityAndSubtotal] of [
    ["大杯", "3 份 · NT$225"],
    ["小杯", "1 份 · NT$65"],
  ] as const) {
    const row = itemPanel.locator(".summary-list > li").filter({ hasText: option });
    await expect(row).toHaveCount(1);
    await expect(row.getByText(option, { exact: true })).toBeVisible();
    await expect(row.getByText(quantityAndSubtotal, { exact: true })).toBeVisible();
  }
  await expect(itemPanel.getByText("小美 2 份")).toBeVisible();

  await page.getByRole("tab", { name: "依參與者" }).click();
  for (const [nickname, total] of [
    ["Host", "NT$75"],
    ["小美", "NT$150"],
    ["阿明", "NT$65"],
  ] as const) {
    const heading = page.getByRole("heading", { name: nickname, exact: true });
    await expect(heading).toBeVisible();
    await expect(heading.locator("..").getByText(total, { exact: true })).toBeVisible();
  }
  await expect(page.getByRole("heading", { name: "佳佳" })).toHaveCount(0);
}

test("four participants receive live orders, menu correction, and lock before reload persistence", async ({
  browser,
  page: host,
}) => {
  const guestContexts = await Promise.all([
    browser.newContext(),
    browser.newContext(),
    browser.newContext(),
  ]);
  try {
    await host.goto("/");
    const created = await host.evaluate(async () => {
      const response = await fetch("/api/rooms", {
        method: "POST",
        headers: { "content-type": "application/json" },
      });
      return { status: response.status, body: await response.json() as { roomId?: string } };
    });
    expect(created.status).toBe(201);
    expect(created.body.roomId).toMatch(/^[0-9a-f-]{36}$/u);
    const roomId = created.body.roomId as string;
    const code = await seedPublishedMenu(roomId);

    await host.goto(`/rooms/${roomId}`);
    await expect(host.getByText("Host（你）")).toBeVisible();
    await expect(host.getByText("同步中", { exact: true })).toHaveCount(0);

    const menuTab = host.getByRole("tab", { name: "菜單" });
    const everyoneTab = host.getByRole("tab", { name: "大家點了" });
    const mineTab = host.getByRole("tab", { name: "我的餐點" });
    await menuTab.focus();
    await host.keyboard.press("ArrowRight");
    await expect(everyoneTab).toBeFocused();
    await expect(everyoneTab).toHaveAttribute("aria-selected", "true");
    await host.keyboard.press("End");
    await expect(mineTab).toBeFocused();
    await expect(mineTab).toHaveAttribute("aria-selected", "true");
    await host.keyboard.press("Home");
    await expect(menuTab).toBeFocused();
    await expect(menuTab).toHaveAttribute("aria-selected", "true");

    const itemTrigger = host.getByRole("button", { name: "自訂 紅茶" });
    await itemTrigger.click();
    await expect(host.getByRole("dialog", { name: "自訂紅茶" })).toBeVisible();
    await host.keyboard.press("Escape");
    await expect(itemTrigger).toBeFocused();

    const lockTrigger = host.getByRole("button", { name: "結束點餐" });
    await lockTrigger.click();
    await expect(host.getByRole("dialog", { name: "確認結束點餐" })).toBeVisible();
    await host.keyboard.press("Escape");
    await expect(lockTrigger).toBeFocused();

    const alice = await joinGuest(guestContexts[0]!, roomId, code, "小美");
    await expect(host.getByRole("list", { name: "房間成員" }).getByText("小美")).toBeVisible();
    await expect(host.getByText("2 位成員", { exact: true })).toBeVisible();

    const [bob, carol] = await Promise.all([
      joinGuest(guestContexts[1]!, roomId, code, "阿明"),
      joinGuest(guestContexts[2]!, roomId, code, "佳佳"),
    ]);

    await addOrder(host, "大杯", 1);
    await addOrder(alice, "大杯", 2);
    await addOrder(bob, "小杯", 1);

    for (const participantPage of [host, alice, bob, carol]) {
      await participantPage.getByRole("tab", { name: "大家點了" }).click();
      for (const nickname of ["Host", "小美", "阿明", "佳佳"]) {
        await expect(participantPage.getByRole("heading", { name: nickname })).toBeVisible();
      }
      await expect(participantPage.getByText("小計 NT$140")).toBeVisible();
      await expect(participantPage.getByText("小計 NT$60")).toBeVisible();
    }

    const correction = await host.evaluate(async ({ roomId, categories }) => {
      const response = await fetch(`/api/rooms/${roomId}/menu`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          expectedVersion: 1,
          categories,
          confirmAffectedLineIds: [],
        }),
      });
      return { status: response.status, body: await response.json() };
    }, {
      roomId,
      categories: [{
        id: CATEGORY_ID,
        name: menu.category.name,
        items: [{
          id: ITEM_ID,
          name: menu.item.name,
          description: menu.item.description,
          basePriceTwd: 65,
          optionGroups: [{
            id: GROUP_ID,
            name: menu.group.name,
            minSelect: 1,
            maxSelect: 1,
            options: menu.options,
          }],
        }],
      }],
    });
    expect(correction.status).toBe(200);

    await alice.getByRole("tab", { name: "我的餐點" }).click();
    await expect(alice.getByText("小計 NT$150")).toBeVisible();
    await expect(alice.getByText(/價格由 NT\$70 調整為 NT\$75/u)).toBeVisible();
    await host.getByRole("tab", { name: "我的餐點" }).click();
    await expect(host.getByText("小計 NT$75")).toBeVisible();
    await bob.getByRole("tab", { name: "我的餐點" }).click();
    await expect(bob.getByText("小計 NT$65")).toBeVisible();
    await carol.getByRole("tab", { name: "菜單" }).click();
    await expect(carol.getByText("起 NT$65", { exact: true })).toBeVisible();

    await carol.getByRole("button", { name: "自訂 紅茶" }).click();
    await carol.getByRole("radio", { name: "大杯" }).check();
    await guestContexts[2]!.setOffline(true);
    await carol.getByRole("button", { name: "加入我的點餐" }).click();
    await expect(
      carol.getByRole("status").filter({ hasText: "目前離線" }),
    ).toBeVisible();
    await expect.poll(() => carol.evaluate((id) => {
      const key = Object.keys(localStorage).find((candidate) => candidate.startsWith(`order-outbox:${id}:`));
      return key ? JSON.parse(localStorage.getItem(key) ?? "{}").entries?.length : 0;
    }, roomId)).toBe(1);

    await bob.getByRole("tab", { name: "我的餐點" }).click();
    await bob.getByRole("button", { name: "編輯 紅茶" }).click();
    await bob.getByRole("button", { name: "增加數量" }).click();
    let releaseLateWrite!: () => void;
    let markLateWriteSeen!: () => void;
    const lateWriteGate = new Promise<void>((resolve) => { releaseLateWrite = resolve; });
    const lateWriteSeen = new Promise<void>((resolve) => { markLateWriteSeen = resolve; });
    await bob.route(`**/rooms/${roomId}*`, async (route) => {
      if (route.request().method() === "POST" && route.request().headers()["next-action"]) {
        markLateWriteSeen();
        await lateWriteGate;
      }
      await route.continue();
    });
    const lateWrite = bob.getByRole("button", { name: "更新我的點餐" }).click();
    await lateWriteSeen;

    await host.getByRole("button", { name: "結束點餐" }).click();
    await expect(host.getByRole("dialog", { name: "確認結束點餐" })).toBeVisible();
    await host.getByRole("button", { name: "確認結束" }).click();
    await expect(host).toHaveURL(`/rooms/${roomId}/summary`);
    await expect(
      alice.getByRole("status").filter({ hasText: "點餐已結束，房間目前為唯讀" }),
    ).toBeVisible();
    await expect(
      bob.getByRole("status").filter({ hasText: "點餐已結束，房間目前為唯讀" }),
    ).toBeVisible();
    releaseLateWrite();
    await lateWrite;
    await expect(
      bob.getByRole("alert").filter({ hasText: /^儲存失敗，請再試一次$/u }),
    ).toBeVisible();

    await guestContexts[2]!.setOffline(false);
    await carol.evaluate(() => window.dispatchEvent(new Event("online")));
    await expect(
      carol.getByRole("status").filter({ hasText: "離線變更無法套用" }),
    ).toBeVisible();
    await expect.poll(() => carol.evaluate((id) => {
      const key = Object.keys(localStorage).find((candidate) => candidate.startsWith(`order-outbox:${id}:`));
      return key ? JSON.parse(localStorage.getItem(key) ?? "{}").entries?.length ?? 0 : 0;
    }, roomId)).toBe(0);

    await expectFinalSummary(host);

    await host.reload();
    await expectFinalSummary(host);

    const finalState = JSON.parse(localSql(`
      select pg_catalog.jsonb_build_object(
        'count', count(*),
        'total', sum(order_lines.quantity * order_lines.unit_price_twd),
        'nicknames', pg_catalog.jsonb_agg(participants.nickname order by participants.nickname)
      )
      from public.order_lines
      join public.participants on participants.id = order_lines.participant_id
      where order_lines.room_id = '${roomId}'::uuid;
    `)) as { count: number; total: number; nicknames: string[] };
    expect(finalState).toEqual({ count: 3, total: 290, nicknames: ["Host", "小美", "阿明"].sort() });
  } finally {
    await Promise.all(guestContexts.map((context) => context.close()));
  }
});
