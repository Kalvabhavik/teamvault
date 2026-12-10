import * as React from "react";
import { cn } from "@/lib/utils";

export const Input = React.forwardRef<
  HTMLInputElement,
  React.InputHTMLAttributes<HTMLInputElement>
>(({ className, type = "text", ...props }, ref) => {
  return (
    <input
      ref={ref}
      type={type}
      className={cn(
        "flex h-10 w-full rounded-2xl border border-black/10 bg-white px-3.5 py-2 text-sm text-[#141415] shadow-sm transition-all placeholder:text-[#8E8E93] focus-visible:border-[#E85D3F]/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E85D3F]/20 disabled:cursor-not-allowed disabled:opacity-50",
        className,
      )}
      {...props}
    />
  );
});
Input.displayName = "Input";

export const Textarea = React.forwardRef<
  HTMLTextAreaElement,
  React.TextareaHTMLAttributes<HTMLTextAreaElement>
>(({ className, ...props }, ref) => {
  return (
    <textarea
      ref={ref}
      className={cn(
        "flex min-h-[76px] w-full rounded-2xl border border-black/10 bg-white px-3.5 py-2 text-sm text-[#141415] shadow-sm transition-all placeholder:text-[#8E8E93] focus-visible:border-[#E85D3F]/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E85D3F]/20 disabled:cursor-not-allowed disabled:opacity-50",
        className,
      )}
      {...props}
    />
  );
});
Textarea.displayName = "Textarea";
