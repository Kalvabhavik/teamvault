"use client";

import * as React from "react";
import { CheckCircle2, Info, AlertTriangle, XCircle, X } from "lucide-react";
import { useWorkspace } from "@/contexts/workspace-context";
import { cn } from "@/lib/utils";

const toneStyles = {
  info: "border-sky-200 bg-white text-slate-900",
  success: "border-emerald-200 bg-emerald-50/95 text-emerald-950",
  warning: "border-amber-200 bg-amber-50/95 text-amber-950",
  error: "border-rose-200 bg-rose-50/95 text-rose-950",
};

const toneIcon = {
  info: <Info className="h-4 w-4 shrink-0 text-sky-600" />,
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
      className="fixed bottom-4 right-4 z-50 flex w-full max-w-sm flex-col gap-2 px-4 sm:px-0"
    >
      {toasts.map((toast) => (
        <div
          key={toast.id}
          className={cn(
            "flex items-start gap-3 rounded-xl border p-3.5 shadow-lg backdrop-blur-sm",
            toneStyles[toast.tone],
          )}
        >
          <div className="mt-0.5">{toneIcon[toast.tone]}</div>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium leading-snug">{toast.title}</p>
            {toast.description ? (
              <p className="mt-0.5 text-xs opacity-80">{toast.description}</p>
            ) : null}
          </div>
          <button
            type="button"
            onClick={() => dismissToast(toast.id)}
            className="rounded p-0.5 opacity-60 transition-opacity hover:opacity-100"
            aria-label="Dismiss notification"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
}
