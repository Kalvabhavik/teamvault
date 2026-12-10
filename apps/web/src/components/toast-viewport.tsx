"use client";

import * as React from "react";
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from "lucide-react";
import { useWorkspace } from "@/contexts/workspace-context";
import { cn } from "@/lib/utils";

const toneStyles = {
  info: "border-black/[0.06] bg-white/95 text-[#141415]",
  success: "border-emerald-500/20 bg-emerald-50/95 text-emerald-950",
  warning: "border-amber-500/25 bg-amber-50/95 text-amber-950",
  error: "border-rose-500/25 bg-rose-50/95 text-rose-950",
};

const toneIcon = {
  info: <Info className="h-4 w-4 shrink-0 text-[#E85D3F]" />,
  success: <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />,
  warning: <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />,
  error: <XCircle className="h-4 w-4 shrink-0 text-rose-600" />,
};

export function ToastViewport() {
  const { toasts, dismissToast } = useWorkspace();

  if (toasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed right-6 top-6 z-40 flex w-[calc(100vw-3rem)] max-w-sm flex-col gap-2.5"
    >
      {toasts.map((toast) => (
        <div
          key={toast.id}
          role="status"
          className={cn(
            "pointer-events-auto flex items-start gap-3 rounded-[20px] border p-3.5 shadow-[0_14px_32px_-8px_rgba(0,0,0,0.16)] backdrop-blur-md transition-all",
            toneStyles[toast.tone],
          )}
        >
          <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-black/[0.04]">
            {toneIcon[toast.tone]}
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold leading-snug">{toast.title}</p>
            {toast.description ? (
              <p className="mt-0.5 text-xs leading-relaxed opacity-80">
                {toast.description}
              </p>
            ) : null}
          </div>
          <button
            type="button"
            onClick={() => dismissToast(toast.id)}
            className="rounded-full p-1 opacity-60 transition-opacity hover:bg-black/5 hover:opacity-100"
            aria-label="Dismiss notification"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
}
