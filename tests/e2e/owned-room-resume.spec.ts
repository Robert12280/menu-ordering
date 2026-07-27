import { expect, test } from "@playwright/test";

test("only the anonymous host can list and return to a created room", async ({
  browser,
  page: host,
}) => {
  await host.goto("/");
  const created = await host.evaluate(async () => {
    const response = await fetch("/api/rooms", {
      method: "POST",
      headers: { "content-type": "application/json" },
    });
    return {
      status: response.status,
      body: await response.json() as { roomId?: string },
    };
  });
  expect(created.status).toBe(201);
  expect(created.body.roomId).toMatch(/^[0-9a-f-]{36}$/u);
  const roomId = created.body.roomId as string;

  await host.goto("/");
  const ownedRooms = host.getByRole("region", { name: "最近的點餐房" });
  const resumeLink = ownedRooms.getByRole("link", { name: /回到房間/u });
  await expect(resumeLink).toHaveAttribute("href", `/rooms/${roomId}/resume`);

  const otherContext = await browser.newContext();
  try {
    const other = await otherContext.newPage();
    await other.goto("/");
    await expect(
      other.getByRole("region", { name: "最近的點餐房" })
        .getByRole("link", { name: /回到房間/u }),
    ).toHaveCount(0);
  } finally {
    await otherContext.close();
  }

  await resumeLink.click();
  await expect(host).toHaveURL(`/rooms/${roomId}/resume`);
  await expect(
    host.getByRole("heading", { name: /恢復房間/u }),
  ).toBeVisible();
  await expect(
    host.getByText("這個房間沒有可恢復的辨識工作。"),
  ).toBeVisible();
});
