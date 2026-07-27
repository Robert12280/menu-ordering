import type { AnchorHTMLAttributes, ButtonHTMLAttributes, ReactNode } from "react";

export type ButtonVariant = "primary" | "secondary" | "text" | "danger";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  pending?: boolean;
  children: ReactNode;
}

export function Button({
  variant = "primary",
  pending = false,
  children,
  className,
  disabled,
  type = "button",
  ...props
}: ButtonProps) {
  return (
    <button
      {...props}
      type={type}
      className={["button", `button-${variant}`, className].filter(Boolean).join(" ")}
      disabled={disabled || pending}
      aria-busy={pending || undefined}
    >
      {children}
      {pending ? <span className="visually-hidden">，處理中</span> : null}
    </button>
  );
}

export interface ButtonLinkProps extends AnchorHTMLAttributes<HTMLAnchorElement> {
  variant?: ButtonVariant;
  children: ReactNode;
}

export function ButtonLink({ variant = "primary", children, className, ...props }: ButtonLinkProps) {
  return (
    <a {...props} className={["button", `button-${variant}`, className].filter(Boolean).join(" ")}>
      {children}
    </a>
  );
}
