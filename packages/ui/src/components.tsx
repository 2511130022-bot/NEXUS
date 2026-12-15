import type { ButtonHTMLAttributes, HTMLAttributes, ReactNode } from "react";

export function GlassPanel({ className = "", ...rest }: HTMLAttributes<HTMLElement>): ReactNode {
  return <section {...rest} className={`nx-glass ${className}`.trim()} />;
}

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "default" | "primary";
}

export function Button({
  variant = "default",
  className = "",
  type = "button",
  ...rest
}: ButtonProps): ReactNode {
  return (
    <button
      {...rest}
      type={type}
      data-variant={variant}
      className={`nx-button ${className}`.trim()}
    />
  );
}
