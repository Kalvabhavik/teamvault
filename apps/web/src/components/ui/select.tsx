"use client";

import * as React from "react";
import { Check, ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

export interface SoftSelectOption {
  value: string;
  label: string;
  description?: string;
}

interface SoftSelectProps {
  value: string;
  onChange: (value: string) => void;
  options: SoftSelectOption[];
  placeholder?: string;
  ariaLabel?: string;
  disabled?: boolean;
  size?: "xs" | "sm" | "md";
  align?: "left" | "right";
  fullWidth?: boolean;
  className?: string;
}

export function SoftSelect({
  value,
  onChange,
  options,
  placeholder = "Select option",
  ariaLabel,
  disabled = false,
  size = "sm",
  align = "left",
  fullWidth = false,
  className,
}: SoftSelectProps) {
  const [open, setOpen] = React.useState(false);
  const rootRef = React.useRef<HTMLDivElement>(null);

  const selected = options.find((opt) => opt.value === value);

  React.useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const sizeStyles =
    size === "xs"
      ? "h-7 px-3 text-[11px]"
      : size === "md"
        ? "h-10 px-4 text-xs"
        : "h-9 px-3.5 text-xs";

  return (
    <div
      ref={rootRef}
      className={cn(
        "relative inline-block",
        fullWidth && "w-full",
        className,
      )}
    >
      <button
        type="button"
        disabled={disabled}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
        className={cn(
          "soft-select-trigger inline-flex items-center justify-between gap-2 rounded-full border border-black/[0.08] bg-white font-medium text-[#141415] shadow-sm transition-all hover:bg-[#FAFAFB] hover:shadow focus:outline-none focus:ring-2 focus:ring-[#E85D3F]/35 disabled:pointer-events-none disabled:opacity-50",
          sizeStyles,
          fullWidth && "w-full rounded-2xl",
        )}
      >
        <span className="truncate">
          {selected ? selected.label : placeholder}
        </span>
        <ChevronDown
          className={cn(
            "h-3.5 w-3.5 shrink-0 text-[#71717A] transition-transform duration-200",
            open && "rotate-180 text-[#E85D3F]",
          )}
        />
      </button>

      {open ? (
        <div
          role="listbox"
          aria-label={ariaLabel}
          className={cn(
            "soft-select-menu absolute z-50 mt-2 min-w-[180px] overflow-hidden rounded-[20px] border border-black/[0.06] bg-white/95 p-1.5 shadow-[0_20px_45px_-12px_rgba(0,0,0,0.22)] backdrop-blur-md",
            fullWidth ? "left-0 right-0" : align === "right" ? "right-0" : "left-0",
          )}
        >
          <div className="max-h-60 overflow-y-auto space-y-0.5">
            {options.map((opt) => {
              const isSelected = opt.value === value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  onClick={() => {
                    onChange(opt.value);
                    setOpen(false);
                  }}
                  className={cn(
                    "flex w-full items-center justify-between gap-2 rounded-2xl px-3 py-2 text-left text-xs transition-colors",
                    isSelected
                      ? "bg-[#E85D3F]/12 font-semibold text-[#C84326]"
                      : "text-[#27272A] hover:bg-[#F3F3F4]",
                  )}
                >
                  <div className="min-w-0">
                    <div className="truncate">{opt.label}</div>
                    {opt.description ? (
                      <div className="truncate text-[10px] font-normal text-[#71717A]">
                        {opt.description}
                      </div>
                    ) : null}
                  </div>
                  {isSelected ? (
                    <Check className="h-3.5 w-3.5 shrink-0 text-[#E85D3F]" />
                  ) : null}
                </button>
              );
            })}
          </div>
        </div>
      ) : null}
    </div>
  );
}
