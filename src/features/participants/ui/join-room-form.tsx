"use client";

import { useRouter } from "next/navigation";
import { FormEvent, useRef, useState } from "react";
import { Button } from "@/ui/button";
import { Field } from "@/ui/field";
import { InlineNotice } from "@/ui/inline-notice";

type JoinCredential =
  | { kind: "roomCode" }
  | { kind: "inviteToken"; inviteToken: string };

interface JoinRoomFormProps {
  credential: JoinCredential;
}

const errorMessages: Record<string, string> = {
  invalid_nickname: "暱稱必須為 1 至 20 個字元，請調整後再試",
  invalid_join_request: "請確認房間代碼與暱稱後再試",
  auth_failed: "無法建立匿名身分，請稍後再試",
  room_unavailable: "找不到可加入的房間，請確認代碼後再試",
  invalid_credential: "邀請資訊無效，請向建立者索取新的邀請連結",
  nickname_taken: "這個暱稱已有人使用，請換一個暱稱",
  room_full: "房間人數已滿，請聯絡建立者確認",
  rate_limited: "嘗試次數過多，請稍後再試",
  request_identity_failed: "無法建立匿名身分，請稍後再試",
  join_failed: "加入房間失敗，請稍後再試",
};

const nicknameErrorCodes = new Set(["invalid_nickname", "nickname_taken"]);
const credentialErrorCodes = new Set(["room_unavailable", "invalid_credential"]);

export function JoinRoomForm({ credential }: JoinRoomFormProps) {
  const router = useRouter();
  const inFlight = useRef(false);
  const [nickname, setNickname] = useState("");
  const [roomCode, setRoomCode] = useState("");
  const [pending, setPending] = useState(false);
  const [errorCode, setErrorCode] = useState<string>();
  const [joined, setJoined] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current) return;
    inFlight.current = true;
    setPending(true);
    setErrorCode(undefined);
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
        setErrorCode(code in errorMessages ? code : "join_failed");
        return;
      }

      setJoined(true);
      router.push(`/rooms/${payload.roomId}`);
    } catch {
      setErrorCode("join_failed");
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  }

  const errorMessage = errorCode ? errorMessages[errorCode] : undefined;
  const nicknameError =
    errorCode && nicknameErrorCodes.has(errorCode) ? errorMessage : undefined;
  const credentialError =
    credential.kind === "roomCode" &&
    errorCode &&
    credentialErrorCodes.has(errorCode)
      ? errorMessage
      : undefined;
  const formError =
    errorMessage && !nicknameError && !credentialError
      ? errorMessage
      : undefined;

  return (
    <form className="join-room-form" onSubmit={(event) => void submit(event)}>
      {credential.kind === "roomCode" ? (
        <Field id="room-code" label="房間代碼" error={credentialError}>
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
            onChange={(event) =>
              setRoomCode(event.currentTarget.value.toUpperCase().replace(/\s/g, ""))
            }
          />
        </Field>
      ) : null}

      <Field id="nickname" label="暱稱" error={nicknameError}>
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
      </Field>

      <Button type="submit" pending={pending}>
        {pending ? "正在加入…" : "加入房間"}
      </Button>
      {pending ? <p role="status">正在加入房間…</p> : null}
      {joined ? <p role="status">加入成功，正在前往房間…</p> : null}
      {formError ? (
        <InlineNotice tone="danger">{formError}</InlineNotice>
      ) : null}
    </form>
  );
}
