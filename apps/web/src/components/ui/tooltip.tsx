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
        className="inline-flex items-center text-black transition-transform hover:scale-110 focus:outline-none"
      >
        {children ?? <Info className="h-4 w-4" />}
      </button>
      {open ? (
        <span
          role="tooltip"
          className="fixed inset-x-4 bottom-20 z-[70] rounded-none border-2 border-black bg-[#FFE500] px-3 py-2 text-xs font-semibold leading-relaxed text-black shadow-[4px_4px_0px_0px_#000] sm:absolute sm:inset-x-auto sm:bottom-full sm:left-1/2 sm:mb-2 sm:w-64 sm:max-w-[calc(100vw-3rem)] sm:-translate-x-1/2"
        >
          {content}
        </span>
      ) : null}
    </span>
  );
}
