import * as React from "react";
import { cn } from "@/lib/utils";

export type BadgeVariant =
  | "default"
  | "secondary"
  | "outline"
  | "success"
  | "warning"
  | "danger"
  | "info";

const badgeVariants: Record<BadgeVariant, string> = {
  default: "bg-[#E85D3F]/12 text-[#C84326] border-[#E85D3F]/20",
  secondary: "bg-black/[0.06] text-[#3F3F46] border-transparent",
  outline: "bg-white text-[#3F3F46] border-black/10",
  success: "bg-emerald-500/12 text-emerald-700 border-emerald-500/20",
  warning: "bg-amber-500/15 text-amber-800 border-amber-500/25",
  danger: "bg-rose-500/12 text-rose-700 border-rose-500/20",
  info: "bg-sky-500/12 text-sky-700 border-sky-500/20",
};

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  variant?: BadgeVariant;
}

export function Badge({
  className,
  variant = "secondary",
  ...props
}: BadgeProps) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold leading-tight",
        badgeVariants[variant],
        className,
      )}
      {...props}
    />
  );
}
