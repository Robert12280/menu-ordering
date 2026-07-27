"use client";

import { useId } from "react";
import { Button } from "@/ui/button";
import { Dialog } from "@/ui/dialog";
import { InlineNotice } from "@/ui/inline-notice";

interface LockOrderDialogProps {
  open: boolean;
  pending: boolean;
  error: string | null;
  confirmDisabled: boolean;
  originElement?: HTMLElement | null;
  onClose: () => void;
  onConfirm: () => void;
}

export function LockOrderDialog({
  open,
  pending,
  error,
  confirmDisabled,
  originElement,
  onClose,
  onConfirm,
}: LockOrderDialogProps) {
  const cancelId = useId();

  function close() {
    originElement?.focus();
    onClose();
  }

  return (
    <Dialog
      open={open}
      title="確認結束點餐"
      originElement={originElement}
      initialFocusElementId={cancelId}
      onClose={close}
    >
      <div className="lock-order-dialog">
        <p>結束後所有人的餐點都會鎖定，無法再新增或修改。</p>
        {error ? <InlineNotice tone="danger">{error}</InlineNotice> : null}
        <div className="lock-dialog-actions">
          <Button
            id={cancelId}
            variant="secondary"
            disabled={pending}
            onClick={close}
          >
            返回檢查
          </Button>
          <span className="lock-dialog-danger">
            <Button
              variant="danger"
              pending={pending}
              disabled={confirmDisabled}
              onClick={onConfirm}
            >
              {pending ? "結束中…" : "確認結束"}
            </Button>
          </span>
        </div>
      </div>
    </Dialog>
  );
}
