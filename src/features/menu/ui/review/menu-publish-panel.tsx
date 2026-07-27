import { Button } from "@/ui/button";
import { Field } from "@/ui/field";
import { InlineNotice } from "@/ui/inline-notice";

export type MenuPublishPhase =
  | "editing"
  | "saving"
  | "ready"
  | "publishing"
  | "published";

export interface MenuPublishPanelProps {
  phase: MenuPublishPhase;
  roomCode?: string;
  inviteUrl?: string;
  qrCodeDataUrl?: string;
  pending: boolean;
  draftValid: boolean;
  error?: string;
  onSave: () => void;
  onPublish: () => void;
  onCopyInvite: () => void;
  onRetryQrCode: () => void;
  onRotateInvite: () => void;
}

const PHASE_STATUS: Record<MenuPublishPhase, string> = {
  editing: "尚未儲存",
  saving: "儲存中",
  ready: "可以發布",
  publishing: "發布中",
  published: "已發布",
};

export function MenuPublishPanel({
  phase,
  roomCode,
  inviteUrl,
  qrCodeDataUrl,
  pending,
  draftValid,
  error,
  onSave,
  onPublish,
  onCopyInvite,
  onRetryQrCode,
  onRotateInvite,
}: MenuPublishPanelProps) {
  const published = phase === "published";
  const publishIsPrimary = phase === "ready" || phase === "publishing";
  const inviteFieldId = "published-menu-invite-url";

  return (
    <aside className="menu-review-sticky-actions" aria-label="儲存與發布">
      <p aria-live="polite">
        {PHASE_STATUS[phase]}
      </p>

      {error ? (
        <InlineNotice tone="danger">{error}</InlineNotice>
      ) : null}

      <div className="menu-publish-actions">
        <Button
          variant={publishIsPrimary ? "secondary" : "primary"}
          pending={phase === "saving"}
          disabled={pending || (published && !draftValid)}
          onClick={onSave}
        >
          {published ? "套用菜單修正" : "儲存草稿"}
        </Button>
        <Button
          variant={publishIsPrimary ? "primary" : "secondary"}
          pending={phase === "publishing"}
          disabled={pending || !draftValid || published}
          onClick={onPublish}
        >
          發布菜單
        </Button>
      </div>

      {published ? (
        <section className="menu-publish-share" aria-label="發布結果">
          {roomCode ? (
            <p>
              房間代碼 <strong>{roomCode}</strong>
            </p>
          ) : null}

          {inviteUrl ? (
            <>
              <Field id={inviteFieldId} label="邀請連結">
                <input id={inviteFieldId} readOnly value={inviteUrl} />
              </Field>
              <Button
                variant="secondary"
                disabled={pending}
                onClick={onCopyInvite}
              >
                複製邀請連結
              </Button>
              {qrCodeDataUrl ? (
                // The QR encodes only the participant invite URL, never host credentials.
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={qrCodeDataUrl}
                  alt={
                    roomCode
                      ? `房間 ${roomCode} 的邀請 QR code`
                      : "房間邀請 QR Code"
                  }
                />
              ) : (
                <Button
                  variant="secondary"
                  disabled={pending}
                  onClick={onRetryQrCode}
                >
                  重試 QR Code
                </Button>
              )}
            </>
          ) : (
            <Button
              variant="secondary"
              pending={pending}
              onClick={onRotateInvite}
            >
              重新產生邀請連結
            </Button>
          )}
        </section>
      ) : null}
    </aside>
  );
}
