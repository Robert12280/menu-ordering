import type { HTMLAttributes, ReactNode } from "react";

export type InlineNoticeTone = "info" | "success" | "danger";

export interface InlineNoticeProps extends HTMLAttributes<HTMLDivElement> {
  tone?: InlineNoticeTone;
  children: ReactNode;
}

export function InlineNotice({ tone = "info", children, className, ...props }: InlineNoticeProps) {
  return (
    <div {...props} className={["inline-notice", `inline-notice-${tone}`, className].filter(Boolean).join(" ")} role={tone === "danger" ? "alert" : "status"}>
      {children}
    </div>
  );
}
