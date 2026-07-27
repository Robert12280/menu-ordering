import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MAX_SOURCE_BYTES } from "../domain/image-policy";
import { MenuUploadForm } from "./menu-upload-form";

const { getBrowserSupabaseClient, normalizeImage, uploadToSignedUrl } =
  vi.hoisted(() => ({
    getBrowserSupabaseClient: vi.fn(),
    normalizeImage: vi.fn(),
    uploadToSignedUrl: vi.fn(),
  }));

vi.mock("@/lib/supabase/browser", () => ({ getBrowserSupabaseClient }));
vi.mock("../browser/normalize-image", () => ({ normalizeImage }));

const PNG_BYTES = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00,
  0x0d, 0x49, 0x48, 0x44, 0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00,
  0x00, 0x01, 0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4, 0x89,
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x44, 0x41, 0x54, 0x08, 0xd7, 0x63,
  0xf8, 0xcf, 0xc0, 0xf0, 0x1f, 0x00, 0x05, 0x00, 0x01, 0xff, 0x89,
  0x99, 0x3d, 0x1d, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44,
  0xae, 0x42, 0x60, 0x82,
]);

function pngFile(name: string): File {
  return new File([PNG_BYTES], name, { type: "image/png" });
}

describe("MenuUploadForm", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("URL", {
      createObjectURL: vi.fn((file: File) => `blob:${file.name}`),
      revokeObjectURL: vi.fn(),
    });
    normalizeImage.mockResolvedValue({
      blob: new Blob([new Uint8Array(200)], { type: "image/webp" }),
      width: 1,
      height: 1,
      mimeType: "image/webp",
    });
    uploadToSignedUrl.mockResolvedValue({ data: { path: "stored" }, error: null });
    getBrowserSupabaseClient.mockReturnValue({
      storage: { from: vi.fn(() => ({ uploadToSignedUrl })) },
    });
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("keeps file selection disabled on the server and enables it on the client", () => {
    expect(renderToString(<MenuUploadForm />)).toContain('disabled=""');

    render(<MenuUploadForm />);

    expect(screen.getByLabelText("選擇菜單圖片")).toBeEnabled();
  });

  it("rejects a ninth selected image", async () => {
    const user = userEvent.setup();
    render(<MenuUploadForm />);
    const input = screen.getByLabelText("選擇菜單圖片");

    await user.upload(
      input,
      Array.from({ length: 8 }, (_, index) => pngFile(`${index + 1}.png`)),
    );
    await user.upload(input, pngFile("9.png"));

    expect(screen.getByRole("alert")).toHaveTextContent(
      "每個房間最多上傳 8 張圖片",
    );
    expect(screen.getAllByRole("listitem")).toHaveLength(8);
  });

  it("rejects a source that is one byte over the byte limit", async () => {
    const user = userEvent.setup();
    render(<MenuUploadForm />);
    const oversized = new File(
      [new Uint8Array(MAX_SOURCE_BYTES + 1)],
      "too-large.jpg",
      { type: "image/jpeg" },
    );

    await user.upload(screen.getByLabelText("選擇菜單圖片"), oversized);

    expect(screen.getByRole("alert")).toHaveTextContent(
      "每張原始圖片不得超過 20 MB",
    );
    expect(screen.queryAllByRole("listitem")).toHaveLength(0);
  });

  it("reorders and removes selected image thumbnails", async () => {
    const user = userEvent.setup();
    render(<MenuUploadForm />);

    await user.upload(screen.getByLabelText("選擇菜單圖片"), [
      pngFile("front.png"),
      pngFile("back.png"),
    ]);
    await user.click(
      screen.getByRole("button", { name: "將 back.png 往前移" }),
    );

    let items = screen.getAllByRole("listitem");
    expect(within(items[0]).getByText("back.png")).toBeVisible();
    expect(within(items[1]).getByText("front.png")).toBeVisible();

    await user.click(
      screen.getByRole("button", { name: "移除 back.png" }),
    );

    items = screen.getAllByRole("listitem");
    expect(items).toHaveLength(1);
    expect(within(items[0]).getByText("front.png")).toBeVisible();
  });

  it("freezes removal and ordering controls while an upload is pending", async () => {
    let resolveRoomRequest!: (response: Response) => void;
    vi.stubGlobal(
      "fetch",
      vi.fn(
        () =>
          new Promise<Response>((resolve) => {
            resolveRoomRequest = resolve;
          }),
      ),
    );
    const user = userEvent.setup();
    render(<MenuUploadForm />);

    await user.upload(screen.getByLabelText("選擇菜單圖片"), [
      pngFile("front.png"),
      pngFile("back.png"),
    ]);
    await user.click(
      screen.getByRole("button", { name: "建立房間並上傳" }),
    );

    const moveBackForward = screen.getByRole("button", {
      name: "將 back.png 往前移",
    });
    const moveFrontBackward = screen.getByRole("button", {
      name: "將 front.png 往後移",
    });
    const removeFront = screen.getByRole("button", {
      name: "移除 front.png",
    });
    expect(moveBackForward).toBeDisabled();
    expect(moveFrontBackward).toBeDisabled();
    expect(removeFront).toBeDisabled();

    await user.click(moveBackForward);
    await user.click(removeFront);

    const items = screen.getAllByRole("listitem");
    expect(items).toHaveLength(2);
    expect(within(items[0]).getByText("front.png")).toBeVisible();
    expect(within(items[1]).getByText("back.png")).toBeVisible();

    resolveRoomRequest(
      new Response(JSON.stringify({ error: { code: "test_complete" } }), {
        status: 500,
      }),
    );
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "上傳失敗，請稍後再試",
    );
  });

  it("creates a room, normalizes images, and uploads with the signed token", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ roomId: "room-id" }), { status: 201 }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            imageId: "image-id",
            signedUpload: {
              path: "room-id/image-id",
              token: "signed-token",
            },
          }),
          { status: 201 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            imageId: "image-id",
            jobId: "job-id",
            position: 0,
            status: "queued",
          }),
          { status: 201 },
        ),
      );
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();
    const file = pngFile("menu.png");
    render(<MenuUploadForm />);

    await user.upload(screen.getByLabelText("選擇菜單圖片"), file);
    await user.click(
      screen.getByRole("button", { name: "建立房間並上傳" }),
    );

    expect(normalizeImage).toHaveBeenCalledWith(file);
    expect(fetchMock).toHaveBeenNthCalledWith(1, "/api/rooms", {
      method: "POST",
      headers: { "content-type": "application/json" },
    });
    expect(fetchMock.mock.calls[1][0]).toBe("/api/rooms/room-id/images");
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toMatchObject({
      action: "prepare",
      sourceMimeType: "image/png",
      mimeType: "image/webp",
    });
    expect(uploadToSignedUrl).toHaveBeenCalledWith(
      "room-id/image-id",
      "signed-token",
      expect.any(Blob),
      { contentType: "image/webp" },
    );
    expect(fetchMock.mock.calls[2][0]).toBe("/api/rooms/room-id/images");
    expect(JSON.parse(fetchMock.mock.calls[2][1].body)).toEqual({
      action: "confirm",
      imageId: "image-id",
      mimeType: "image/webp",
      byteSize: 200,
      width: 1,
      height: 1,
    });
    expect(uploadToSignedUrl.mock.invocationCallOrder[0]).toBeLessThan(
      fetchMock.mock.invocationCallOrder[2],
    );
    expect(screen.getByRole("status")).toHaveTextContent(
      "1 / 1 張圖片已排入辨識",
    );
  });

  it("shows each page queued, polls to completed, and opens host review", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ roomId: "room-id" }), { status: 201 }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            imageId: "image-id",
            signedUpload: {
              path: "room-id/image-id",
              token: "signed-token",
            },
          }),
          { status: 201 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            imageId: "image-id",
            jobId: "job-id",
            position: 0,
            status: "queued",
          }),
          { status: 201 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            roomId: "room-id",
            pages: [
              {
                imageId: "image-id",
                jobId: "job-id",
                position: 0,
                status: "completed",
                attempts: 1,
              },
            ],
            allTerminal: true,
            reviewReady: true,
          }),
          { status: 200 },
        ),
      );
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();
    render(<MenuUploadForm />);

    await user.upload(
      screen.getByLabelText("選擇菜單圖片"),
      pngFile("front.png"),
    );
    await user.click(
      screen.getByRole("button", { name: "建立房間並上傳" }),
    );

    const page = await screen.findByTestId("recognition-page-1");
    expect(page).toHaveTextContent("第 1 頁等待辨識");
    expect(await within(page).findByText("第 1 頁已完成")).toBeVisible();
    expect(
      screen.getByRole("link", { name: "開始校對菜單" }),
    ).toHaveAttribute("href", "/rooms/room-id/review");
  });

  it("exposes only safe failed progress metadata for fail-fast E2E checks", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ roomId: "room-id" }), { status: 201 }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            imageId: "image-id",
            signedUpload: {
              path: "room-id/image-id",
              token: "signed-token",
            },
          }),
          { status: 201 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            imageId: "image-id",
            jobId: "job-id",
            position: 0,
            status: "queued",
          }),
          { status: 201 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            roomId: "room-id",
            pages: [
              {
                imageId: "image-id",
                jobId: "job-id",
                position: 0,
                status: "failed",
                attempts: 3,
              },
            ],
            allTerminal: true,
            reviewReady: true,
          }),
          { status: 200 },
        ),
      );
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();
    render(<MenuUploadForm />);

    await user.upload(
      screen.getByLabelText("選擇菜單圖片"),
      pngFile("failed.png"),
    );
    await user.click(
      screen.getByRole("button", { name: "建立房間並上傳" }),
    );

    const page = await screen.findByTestId("recognition-page-1");
    expect(await within(page).findByText("第 1 頁辨識失敗，可重新上傳")).toBeVisible();
    expect(page).toHaveAttribute("data-status", "failed");
    expect(page).toHaveAttribute("data-attempt-count", "3");
    expect(page).not.toHaveAttribute("data-code");
    expect(page).not.toHaveAttribute("data-message");
    expect(page).not.toHaveAttribute("data-path");
    expect(page).not.toHaveAttribute("data-token");
  });

  it("aborts the reservation when the signed upload transport fails", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ roomId: "room-id" }), { status: 201 }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            imageId: "image-id",
            signedUpload: {
              path: "room-id/image-id",
              token: "signed-token",
            },
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ aborted: true }), { status: 200 }),
      );
    vi.stubGlobal("fetch", fetchMock);
    uploadToSignedUrl.mockResolvedValue({
      data: null,
      error: { message: "transport failed" },
    });
    const user = userEvent.setup();
    render(<MenuUploadForm />);

    await user.upload(
      screen.getByLabelText("選擇菜單圖片"),
      pngFile("menu.png"),
    );
    await user.click(
      screen.getByRole("button", { name: "建立房間並上傳" }),
    );

    expect(fetchMock).toHaveBeenNthCalledWith(
      3,
      "/api/rooms/room-id/images",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "abort", imageId: "image-id" }),
      },
    );
    expect(screen.getByRole("alert")).toHaveTextContent(
      "圖片傳輸失敗，請稍後再試",
    );
  });
});
