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
  default: "bg-[#FFE500] text-black",
  secondary: "bg-[#F4F1EA] text-black",
  outline: "bg-white text-black",
  success: "bg-[#7DF9AA] text-black",
  warning: "bg-[#FFBE3B] text-black",
  danger: "bg-[#FF6B6B] text-black",
  info: "bg-[#70E1FF] text-black",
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
        "inline-flex items-center gap-1 rounded-none border-2 border-black px-2 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider leading-tight",
        badgeVariants[variant],
        className,
      )}
      {...props}
    />
  );
}
