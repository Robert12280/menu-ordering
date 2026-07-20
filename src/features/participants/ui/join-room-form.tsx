"use client";

import { useRouter } from "next/navigation";
import { FormEvent, useRef, useState } from "react";

type JoinCredential =
  | { kind: "roomCode" }
  | { kind: "inviteToken"; inviteToken: string };

interface JoinRoomFormProps {
  credential: JoinCredential;
}

const errorMessages: Record<string, string> = {
  invalid_nickname: "暱稱必須為 1 至 20 個字元",
  invalid_join_request: "請確認房間代碼與暱稱",
  auth_failed: "無法建立匿名身分，請稍後再試",
  room_unavailable: "找不到可加入的房間",
  invalid_credential: "邀請資訊無效",
  nickname_taken: "這個暱稱已有人使用",
  room_full: "房間人數已滿",
  join_failed: "加入房間失敗，請稍後再試",
};

export function JoinRoomForm({ credential }: JoinRoomFormProps) {
  const router = useRouter();
  const inFlight = useRef(false);
  const [nickname, setNickname] = useState("");
  const [roomCode, setRoomCode] = useState("");
  const [pending, setPending] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string>();
  const [joined, setJoined] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current) return;
    inFlight.current = true;
    setPending(true);
    setErrorMessage(undefined);
    setJoined(false);

    try {
      const body =
        credential.kind === "roomCode"
          ? { nickname, roomCode }
          : { nickname, inviteToken: credential.inviteToken };
      const response = await fetch("/api/join", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      const payload = (await response.json().catch(() => null)) as {
        roomId?: unknown;
        participantId?: unknown;
        error?: { code?: unknown };
      } | null;

      if (
        !response.ok ||
        typeof payload?.roomId !== "string" ||
        typeof payload.participantId !== "string"
      ) {
        const code =
          typeof payload?.error?.code === "string"
            ? payload.error.code
            : "join_failed";
        setErrorMessage(errorMessages[code] ?? errorMessages.join_failed);
        return;
      }

      setJoined(true);
      router.push(`/rooms/${payload.roomId}`);
    } catch {
      setErrorMessage(errorMessages.join_failed);
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  }

  return (
    <form className="join-room-form" onSubmit={(event) => void submit(event)}>
      {credential.kind === "roomCode" ? (
        <label htmlFor="room-code">
          房間代碼
          <input
            id="room-code"
            name="roomCode"
            type="text"
            autoComplete="off"
            autoCapitalize="characters"
            inputMode="text"
            maxLength={6}
            required
            value={roomCode}
            onChange={(event) => setRoomCode(event.currentTarget.value)}
          />
        </label>
      ) : null}

      <label htmlFor="nickname">
        暱稱
        <input
          id="nickname"
          name="nickname"
          type="text"
          autoComplete="nickname"
          maxLength={512}
          required
          value={nickname}
          onChange={(event) => setNickname(event.currentTarget.value)}
        />
      </label>

      <button type="submit" disabled={pending}>
        {pending ? "正在加入…" : "加入房間"}
      </button>
      {pending ? <p role="status">正在加入房間…</p> : null}
      {joined ? <p role="status">加入成功，正在前往房間…</p> : null}
      {errorMessage ? <p role="alert">{errorMessage}</p> : null}
    </form>
  );
}
