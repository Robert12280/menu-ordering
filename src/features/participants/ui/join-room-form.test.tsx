import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { push } = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

import { JoinRoomForm } from "./join-room-form";

const ROOM_ID = "10000000-0000-4000-8000-000000000001";
const PARTICIPANT_ID = "20000000-0000-4000-8000-000000000002";
const INVITE_TOKEN = "0123456789abcdef0123456789abcdef";

function deferredResponse() {
  let resolve!: (response: Response) => void;
  const promise = new Promise<Response>((next) => {
    resolve = next;
  });
  return { promise, resolve };
}

describe("JoinRoomForm", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    sessionStorage.clear();
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("renders labelled mobile-friendly short-code controls", () => {
    render(<JoinRoomForm credential={{ kind: "roomCode" }} />);

    expect(screen.getByLabelText("房間代碼")).toHaveAttribute(
      "inputmode",
      "text",
    );
    expect(screen.getByLabelText("房間代碼")).toHaveAttribute(
      "autocomplete",
      "off",
    );
    expect(screen.getByLabelText("暱稱")).toHaveAttribute(
      "autocomplete",
      "nickname",
    );
    expect(screen.getByRole("button", { name: "加入房間" })).toBeEnabled();
  });

  it("does not render or persist an invite token", () => {
    const { container } = render(
      <JoinRoomForm
        credential={{ kind: "inviteToken", inviteToken: INVITE_TOKEN }}
      />,
    );

    expect(container.textContent).not.toContain(INVITE_TOKEN);
    expect(container.innerHTML).not.toContain(INVITE_TOKEN);
    expect(JSON.stringify(localStorage)).not.toContain(INVITE_TOKEN);
    expect(JSON.stringify(sessionStorage)).not.toContain(INVITE_TOKEN);
    expect(screen.queryByLabelText("房間代碼")).not.toBeInTheDocument();
  });

  it("prevents duplicate submit while preserving nickname on failure", async () => {
    const pending = deferredResponse();
    const fetchMock = vi.fn(() => pending.promise);
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();
    render(<JoinRoomForm credential={{ kind: "roomCode" }} />);

    await user.type(screen.getByLabelText("房間代碼"), "2AB3CD");
    await user.type(screen.getByLabelText("暱稱"), "小美");
    await user.click(screen.getByRole("button", { name: "加入房間" }));

    expect(screen.getByRole("button", { name: /正在加入/u })).toBeDisabled();
    expect(screen.getByRole("status")).toHaveTextContent("正在加入房間");
    await user.click(screen.getByRole("button", { name: /正在加入/u }));
    expect(fetchMock).toHaveBeenCalledOnce();

    pending.resolve(
      new Response(JSON.stringify({ error: { code: "nickname_taken" } }), {
        status: 409,
      }),
    );
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "這個暱稱已有人使用",
    );
    expect(screen.getByLabelText("暱稱")).toHaveValue("小美");
    expect(screen.getByLabelText("暱稱")).toHaveAttribute(
      "aria-describedby",
      expect.stringContaining("nickname-error"),
    );
    expect(screen.getByLabelText("暱稱")).toHaveAttribute(
      "aria-invalid",
      "true",
    );
    expect(screen.getByLabelText("房間代碼")).not.toHaveAttribute(
      "aria-invalid",
    );
    expect(push).not.toHaveBeenCalled();
  });

  it("redirects only after a committed short-code join succeeds", async () => {
    const pending = deferredResponse();
    const fetchMock = vi.fn(() => pending.promise);
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();
    render(<JoinRoomForm credential={{ kind: "roomCode" }} />);

    await user.type(screen.getByLabelText("房間代碼"), "2ab3cd");
    await user.type(screen.getByLabelText("暱稱"), " Amy ");
    await user.click(screen.getByRole("button", { name: "加入房間" }));
    expect(push).not.toHaveBeenCalled();

    pending.resolve(
      new Response(JSON.stringify({ roomId: ROOM_ID, participantId: PARTICIPANT_ID })),
    );
    await screen.findByText("加入成功，正在前往房間…");
    expect(fetchMock).toHaveBeenCalledWith("/api/join", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ nickname: " Amy ", roomCode: "2AB3CD" }),
    });
    expect(push).toHaveBeenCalledWith(`/rooms/${ROOM_ID}`);
  });

  it("normalizes the visible room code and keeps the error beside the field", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ error: { code: "room_unavailable" } }), {
        status: 404,
      }),
    ));
    const user = userEvent.setup();
    render(<JoinRoomForm credential={{ kind: "roomCode" }} />);

    await user.type(screen.getByLabelText("房間代碼"), "ab12cd");
    expect(screen.getByLabelText("房間代碼")).toHaveValue("AB12CD");
    await user.type(screen.getByLabelText("暱稱"), "小美");
    await user.click(screen.getByRole("button", { name: "加入房間" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "找不到可加入的房間，請確認代碼後再試",
    );
    expect(screen.getByLabelText("房間代碼")).toHaveAttribute(
      "aria-describedby",
      expect.stringContaining("room-code-error"),
    );
  });

  it("submits the invite token once without displaying it", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ roomId: ROOM_ID, participantId: PARTICIPANT_ID })),
    );
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();
    const { container } = render(
      <JoinRoomForm
        credential={{ kind: "inviteToken", inviteToken: INVITE_TOKEN }}
      />,
    );

    await user.type(screen.getByLabelText("暱稱"), "小美");
    await user.click(screen.getByRole("button", { name: "加入房間" }));

    expect(fetchMock).toHaveBeenCalledOnce();
    expect(fetchMock).toHaveBeenCalledWith("/api/join", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ nickname: "小美", inviteToken: INVITE_TOKEN }),
    });
    expect(container.textContent).not.toContain(INVITE_TOKEN);
    expect(push).toHaveBeenCalledWith(`/rooms/${ROOM_ID}`);
  });
});
