import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { refresh, replace } = vi.hoisted(() => ({
  refresh: vi.fn(),
  replace: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh, replace }),
}));

import type { HostRecognitionProgress } from "../server/recognition-progress";
import { RecognitionResume } from "./recognition-resume";

const ROOM_ID = "10000000-0000-4000-8000-000000000001";
const activeProgress: HostRecognitionProgress = {
  roomId: ROOM_ID,
  roomStatus: "recognizing",
  pages: [
    {
      imageId: "20000000-0000-4000-8000-000000000002",
      jobId: "30000000-0000-4000-8000-000000000003",
      position: 0,
      status: "processing",
      attempts: 1,
    },
  ],
  allTerminal: false,
  reviewReady: false,
};

function progressResponse(
  overrides: Partial<HostRecognitionProgress> = {},
): Response {
  return new Response(
    JSON.stringify({
      ...activeProgress,
      ...overrides,
    }),
    { status: 200 },
  );
}

describe("RecognitionResume", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    Object.defineProperty(document, "hidden", {
      configurable: true,
      value: false,
    });
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("renders safe initial page progress", () => {
    render(<RecognitionResume initialProgress={activeProgress} />);

    const item = screen.getByTestId("recognition-page-1");
    expect(item).toHaveTextContent("辨識中");
    expect(item).toHaveTextContent("嘗試 1 次");
    expect(item).not.toHaveAttribute("data-path");
    expect(
      screen.getAllByRole("region", { name: "菜單辨識進度" }),
    ).toHaveLength(1);
    expect(document.querySelectorAll("[aria-live='polite']")).toHaveLength(1);
    expect(screen.getByRole("status")).toHaveAttribute("aria-atomic", "true");
  });

  it("polls to reviewing, offers review, and stops polling", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      progressResponse({
        roomStatus: "reviewing",
        pages: [{ ...activeProgress.pages[0], status: "completed" }],
        allTerminal: true,
        reviewReady: true,
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    render(<RecognitionResume initialProgress={activeProgress} />);
    await act(() => vi.advanceTimersByTimeAsync(500));

    expect(screen.getByRole("link", { name: "開始校對菜單" }))
      .toHaveAttribute("href", `/rooms/${ROOM_ID}/review`);

    await act(() => vi.advanceTimersByTimeAsync(5_000));
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("keeps known progress and retries a temporary failure with backoff", async () => {
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce(progressResponse());
    vi.stubGlobal("fetch", fetchMock);

    render(<RecognitionResume initialProgress={activeProgress} />);
    await act(() => vi.advanceTimersByTimeAsync(500));

    expect(screen.getByRole("alert")).toHaveTextContent(
      "進度暫時無法更新，將自動重試。",
    );
    expect(screen.getByTestId("recognition-page-1")).toHaveTextContent(
      "辨識中",
    );

    await act(() => vi.advanceTimersByTimeAsync(999));
    expect(fetchMock).toHaveBeenCalledOnce();
    await act(() => vi.advanceTimersByTimeAsync(1));
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("bounds repeated retry delays at two seconds", async () => {
    const fetchMock = vi.fn().mockRejectedValue(new Error("offline"));
    vi.stubGlobal("fetch", fetchMock);

    render(<RecognitionResume initialProgress={activeProgress} />);
    await act(() => vi.advanceTimersByTimeAsync(500));
    await act(() => vi.advanceTimersByTimeAsync(1_000));
    await act(() => vi.advanceTimersByTimeAsync(2_000));
    await act(() => vi.advanceTimersByTimeAsync(2_000));

    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it("pauses while hidden and refreshes when visible again", async () => {
    const fetchMock = vi.fn().mockResolvedValue(progressResponse());
    vi.stubGlobal("fetch", fetchMock);

    render(<RecognitionResume initialProgress={activeProgress} />);
    await act(() => vi.advanceTimersByTimeAsync(250));
    Object.defineProperty(document, "hidden", {
      configurable: true,
      value: true,
    });
    document.dispatchEvent(new Event("visibilitychange"));
    await act(() => vi.advanceTimersByTimeAsync(1_000));
    expect(fetchMock).not.toHaveBeenCalled();

    Object.defineProperty(document, "hidden", {
      configurable: true,
      value: false,
    });
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it.each(["open", "locked"] as const)(
    "moves a room that becomes %s to ordering",
    async (roomStatus) => {
      vi.stubGlobal(
        "fetch",
        vi.fn().mockResolvedValue(progressResponse({ roomStatus })),
      );

      render(<RecognitionResume initialProgress={activeProgress} />);
      await act(() => vi.advanceTimersByTimeAsync(500));

      expect(replace).toHaveBeenCalledWith(`/rooms/${ROOM_ID}`);
    },
  );

  it("refreshes the server route and stops polling when the room no longer exists", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 404 }));
    vi.stubGlobal("fetch", fetchMock);

    render(<RecognitionResume initialProgress={activeProgress} />);
    await act(() => vi.advanceTimersByTimeAsync(500));

    expect(refresh).toHaveBeenCalledOnce();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    await act(() => vi.advanceTimersByTimeAsync(5_000));
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("refreshes and stops polling when progress reports an expired room", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      progressResponse({ roomStatus: "expired", allTerminal: true }),
    );
    vi.stubGlobal("fetch", fetchMock);

    render(<RecognitionResume initialProgress={activeProgress} />);
    await act(() => vi.advanceTimersByTimeAsync(500));

    expect(refresh).toHaveBeenCalledOnce();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    await act(() => vi.advanceTimersByTimeAsync(5_000));
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("does not update or redirect after unmount", async () => {
    let resolveFetch!: (response: Response) => void;
    vi.stubGlobal(
      "fetch",
      vi.fn(
        () =>
          new Promise<Response>((resolve) => {
            resolveFetch = resolve;
          }),
      ),
    );

    const { unmount } = render(
      <RecognitionResume initialProgress={activeProgress} />,
    );
    await act(() => vi.advanceTimersByTimeAsync(500));
    unmount();
    await act(async () => {
      resolveFetch(progressResponse({ roomStatus: "open" }));
    });

    expect(replace).not.toHaveBeenCalled();
  });

  it("keeps known progress when a successful response has an unsafe shape", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ roomStatus: "reviewing" }), {
          status: 200,
        }),
      ),
    );

    render(<RecognitionResume initialProgress={activeProgress} />);
    await act(() => vi.advanceTimersByTimeAsync(500));

    expect(screen.getByRole("alert")).toHaveTextContent(
      "進度暫時無法更新，將自動重試。",
    );
    expect(screen.getByTestId("recognition-page-1")).toHaveTextContent(
      "辨識中",
    );
    expect(
      screen.queryByRole("link", { name: "檢查辨識結果" }),
    ).not.toBeInTheDocument();
  });

  it("keeps known progress and retries when the response body is malformed JSON", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response("{not valid json", { status: 200 }),
      )
      .mockResolvedValueOnce(progressResponse());
    vi.stubGlobal("fetch", fetchMock);

    render(<RecognitionResume initialProgress={activeProgress} />);
    await act(() => vi.advanceTimersByTimeAsync(500));

    expect(screen.getByRole("alert")).toHaveTextContent(
      "進度暫時無法更新，將自動重試。",
    );
    expect(screen.getByTestId("recognition-page-1")).toHaveTextContent(
      "辨識中",
    );
    await act(() => vi.advanceTimersByTimeAsync(1_000));
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("keeps known progress and retries when the response room does not match", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        progressResponse({
          roomId: "10000000-0000-4000-8000-000000000099",
        }),
      )
      .mockResolvedValueOnce(progressResponse());
    vi.stubGlobal("fetch", fetchMock);

    render(<RecognitionResume initialProgress={activeProgress} />);
    await act(() => vi.advanceTimersByTimeAsync(500));

    expect(screen.getByRole("alert")).toHaveTextContent(
      "進度暫時無法更新，將自動重試。",
    );
    expect(screen.getByTestId("recognition-page-1")).toHaveTextContent(
      "辨識中",
    );
    await act(() => vi.advanceTimersByTimeAsync(1_000));
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("ignores an invalidated request that resolves after a newer visible poll", async () => {
    let resolveFirst!: (response: Response) => void;
    let resolveSecond!: (response: Response) => void;
    const fetchMock = vi
      .fn()
      .mockImplementationOnce(
        () => new Promise<Response>((resolve) => { resolveFirst = resolve; }),
      )
      .mockImplementationOnce(
        () => new Promise<Response>((resolve) => { resolveSecond = resolve; }),
      );
    vi.stubGlobal("fetch", fetchMock);

    render(<RecognitionResume initialProgress={activeProgress} />);
    await act(() => vi.advanceTimersByTimeAsync(500));

    Object.defineProperty(document, "hidden", { configurable: true, value: true });
    await act(async () => { document.dispatchEvent(new Event("visibilitychange")); });
    Object.defineProperty(document, "hidden", { configurable: true, value: false });
    await act(async () => { document.dispatchEvent(new Event("visibilitychange")); });

    await act(async () => {
      resolveSecond(
        progressResponse({
          roomStatus: "reviewing",
          pages: [{ ...activeProgress.pages[0], status: "completed" }],
          allTerminal: true,
          reviewReady: true,
        }),
      );
    });
    await act(async () => {
      resolveFirst(progressResponse({ roomStatus: "open" }));
    });

    expect(replace).not.toHaveBeenCalled();
    expect(screen.getByRole("link", { name: "開始校對菜單" }))
      .toHaveAttribute("href", `/rooms/${ROOM_ID}/review`);
    await act(() => vi.advanceTimersByTimeAsync(5_000));
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("explains when a draft has no server work to resume", () => {
    render(
      <RecognitionResume
        initialProgress={{
          ...activeProgress,
          roomStatus: "draft",
          pages: [],
        }}
      />,
    );

    expect(
      screen.getByText("這個房間沒有可恢復的辨識工作。"),
    ).toBeVisible();
    expect(screen.getByRole("link", { name: "重新建立房間" }))
      .toHaveAttribute("href", "/rooms/new");
  });

  it("keeps the empty draft state visible when its poll fails", async () => {
    const fetchMock = vi.fn().mockRejectedValue(new Error("offline"));
    vi.stubGlobal("fetch", fetchMock);

    render(
      <RecognitionResume
        initialProgress={{
          ...activeProgress,
          roomStatus: "draft",
          pages: [],
        }}
      />,
    );
    await act(() => vi.advanceTimersByTimeAsync(500));

    expect(screen.getByRole("alert")).toHaveTextContent(
      "進度暫時無法更新，將自動重試。",
    );
    expect(
      screen.getByText("這個房間沒有可恢復的辨識工作。"),
    ).toBeVisible();
    expect(screen.getByRole("link", { name: "重新建立房間" }))
      .toHaveAttribute("href", "/rooms/new");
  });
});
