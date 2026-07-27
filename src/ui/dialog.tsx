"use client";

import { useEffect, useId, useRef, type KeyboardEvent, type ReactNode } from "react";

export interface DialogProps {
  open: boolean;
  title: string;
  originElement?: HTMLElement | null;
  fallbackFocusElementId?: string;
  initialFocusElementId?: string;
  onClose: () => void;
  children: ReactNode;
}

interface DialogSurfaceProps extends DialogProps {
  className?: string;
}

const focusableSelector = [
  "a[href]",
  "button:not([disabled])",
  "input:not([disabled])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "[tabindex]:not([tabindex='-1'])",
].join(",");

export function Dialog(props: DialogProps) {
  return <DialogSurface {...props} className="dialog" />;
}

export function DialogSurface({
  open,
  title,
  originElement,
  fallbackFocusElementId,
  initialFocusElementId,
  onClose,
  children,
  className,
}: DialogSurfaceProps) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);

  function restoreFocus() {
    if (originElement?.isConnected) {
      originElement.focus();
      return;
    }
    document.getElementById(fallbackFocusElementId ?? "")?.focus();
  }

  function close() {
    restoreFocus();
    onClose();
  }

  useEffect(() => {
    if (!open) return;
    const initial = initialFocusElementId ? document.getElementById(initialFocusElementId) : null;
    const first = dialogRef.current?.querySelector<HTMLElement>(focusableSelector);
    (initial instanceof HTMLElement ? initial : first ?? dialogRef.current)?.focus();
  }, [open, initialFocusElementId]);

  function trapFocus(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      close();
      return;
    }
    if (event.key !== "Tab") return;

    const focusable = Array.from(dialogRef.current?.querySelectorAll<HTMLElement>(focusableSelector) ?? []);
    if (focusable.length === 0) {
      event.preventDefault();
      dialogRef.current?.focus();
      return;
    }
    const first = focusable[0];
    const last = focusable.at(-1);
    if (!first || !last) return;
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  if (!open) return null;

  return (
    <div className="dialog-backdrop">
      <div
        ref={dialogRef}
        className={className}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onKeyDown={trapFocus}
      >
        <h2 id={titleId}>{title}</h2>
        {children}
      </div>
    </div>
  );
}
