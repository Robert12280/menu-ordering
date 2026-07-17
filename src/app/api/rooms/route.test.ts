import { beforeEach, expect, it, vi } from "vitest";

const { createRoom } = vi.hoisted(() => ({ createRoom: vi.fn() }));

vi.mock("@/features/rooms/server/rooms", () => ({ createRoom }));

import { POST } from "./route";

beforeEach(() => {
  vi.clearAllMocks();
});

it("creates an anonymous host room", async () => {
  createRoom.mockResolvedValue({
    id: "10000000-0000-0000-0000-000000000001",
  });

  const response = await POST();

  expect(response.status).toBe(201);
  await expect(response.json()).resolves.toEqual({
    roomId: "10000000-0000-0000-0000-000000000001",
  });
});

it("returns a safe error when room creation fails", async () => {
  createRoom.mockRejectedValue(new Error("secret auth response"));

  const response = await POST();

  expect(response.status).toBe(500);
  await expect(response.json()).resolves.toEqual({
    error: { code: "room_creation_failed" },
  });
});
