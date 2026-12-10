"use client";

import * as React from "react";
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from "lucide-react";
import { useWorkspace } from "@/contexts/workspace-context";
import { cn } from "@/lib/utils";

const toneStyles = {
  info: "bg-white text-black",
  success: "bg-[#7DF9AA] text-black",
  warning: "bg-[#FFBE3B] text-black",
  error: "bg-[#FF6B6B] text-black",
};

const toneIcon = {
  info: <Info className="h-4 w-4 shrink-0 text-black" />,
  success: <CheckCircle2 className="h-4 w-4 shrink-0 text-black" />,
  warning: <AlertTriangle className="h-4 w-4 shrink-0 text-black" />,
  error: <XCircle className="h-4 w-4 shrink-0 text-black" />,
};

export function ToastViewport() {
  const { toasts, dismissToast } = useWorkspace();

  if (toasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed right-4 top-16 z-40 flex w-[calc(100vw-2rem)] max-w-sm flex-col gap-2.5"
    >
      {toasts.map((toast) => (
        <div
          key={toast.id}
          role="status"
          className={cn(
            "pointer-events-auto flex items-start gap-3 rounded-none border-2 border-black p-3.5 shadow-[4px_4px_0px_0px_#000] transition-all",
            toneStyles[toast.tone],
          )}
        >
          <div className="mt-0.5 border-2 border-black bg-white p-1">
            {toneIcon[toast.tone]}
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-black uppercase tracking-wide leading-snug">
              {toast.title}
            </p>
            {toast.description ? (
              <p className="mt-1 text-xs font-medium leading-relaxed text-neutral-900">
                {toast.description}
              </p>
            ) : null}
          </div>
          <button
            type="button"
            onClick={() => dismissToast(toast.id)}
            className="border-2 border-black bg-white p-1 text-black hover:bg-[#FFE500]"
            aria-label="Dismiss notification"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
}
