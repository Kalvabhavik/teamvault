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
        "flex h-10 w-full rounded-none border-2 border-black bg-white px-3 py-1.5 text-sm font-medium text-black transition-all placeholder:text-neutral-500 focus-visible:bg-[#FFFDF2] focus-visible:shadow-[3px_3px_0px_0px_#000] focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50",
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
        "flex min-h-[76px] w-full rounded-none border-2 border-black bg-white px-3 py-2 text-sm font-medium text-black transition-all placeholder:text-neutral-500 focus-visible:bg-[#FFFDF2] focus-visible:shadow-[3px_3px_0px_0px_#000] focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50",
        className,
      )}
      {...props}
    />
  );
});
Textarea.displayName = "Textarea";
