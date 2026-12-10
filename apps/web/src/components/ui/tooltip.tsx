"use client";

import * as React from "react";
import { Info } from "lucide-react";
import { cn } from "@/lib/utils";

interface TooltipProps {
  content: string;
  children?: React.ReactNode;
  className?: string;
}

export function Tooltip({ content, children, className }: TooltipProps) {
  const [open, setOpen] = React.useState(false);

  return (
    <span
      className={cn("relative inline-flex items-center", className)}
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
    >
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        onBlur={() => setOpen(false)}
        aria-label={content}
        className="inline-flex items-center text-[#71717A] transition-colors hover:text-[#E85D3F] focus:outline-none"
      >
        {children ?? <Info className="h-4 w-4" />}
      </button>
      {open ? (
        <span
          role="tooltip"
          className="fixed inset-x-4 bottom-20 z-[70] rounded-2xl border border-white/15 bg-[#29292B] px-3.5 py-2.5 text-xs font-normal leading-relaxed text-white shadow-xl sm:absolute sm:inset-x-auto sm:bottom-full sm:left-1/2 sm:mb-2 sm:w-64 sm:max-w-[calc(100vw-3rem)] sm:-translate-x-1/2"
        >
          {content}
        </span>
      ) : null}
    </span>
  );
}
