import * as React from "react";
import { cn } from "@/lib/utils";

export type ButtonVariant =
  | "default"
  | "secondary"
  | "outline"
  | "ghost"
  | "destructive"
  | "success";

export type ButtonSize = "default" | "sm" | "lg" | "icon";

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
}

const variantClasses: Record<ButtonVariant, string> = {
  default:
    "bg-gradient-to-r from-[#F06846] to-[#DF5230] text-white shadow-[0_8px_20px_-4px_rgba(232,93,63,0.48)] hover:brightness-105 active:scale-[0.98]",
  secondary:
    "bg-[#29292B] text-white shadow-sm hover:bg-[#3A3A3C] active:scale-[0.98]",
  outline:
    "border border-black/10 bg-white text-[#141415] shadow-sm hover:bg-[#F7F7F8] active:scale-[0.98]",
  ghost:
    "text-[#52525B] hover:bg-black/[0.05] hover:text-[#141415]",
  destructive:
    "bg-rose-600 text-white shadow-sm hover:bg-rose-700 active:scale-[0.98]",
  success:
    "bg-emerald-600 text-white shadow-sm hover:bg-emerald-700 active:scale-[0.98]",
};

const sizeClasses: Record<ButtonSize, string> = {
  default: "h-9 px-4 py-2 text-xs",
  sm: "h-8 px-3.5 text-xs",
  lg: "h-10 px-5 text-sm",
  icon: "h-9 w-9 p-0",
};

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  (
    { className, variant = "default", size = "default", type = "button", ...props },
    ref,
  ) => {
    return (
      <button
        ref={ref}
        type={type}
        className={cn(
          "inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-full font-semibold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E85D3F]/50 focus-visible:ring-offset-1 disabled:pointer-events-none disabled:opacity-50",
          variantClasses[variant],
          sizeClasses[size],
          className,
        )}
        {...props}
      />
    );
  },
);
Button.displayName = "Button";
