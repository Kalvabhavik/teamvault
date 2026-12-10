"use client";

import * as React from "react";
import { BookOpen, FileText, Hash, Layers, X } from "lucide-react";
import type { CitationItem } from "@/types/api";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

interface CitationDrawerProps {
  open: boolean;
  onClose: () => void;
  citations: CitationItem[];
  selectedIndex: number;
  onSelectIndex: (index: number) => void;
}

export function CitationDrawer({
  open,
  onClose,
  citations,
  selectedIndex,
  onSelectIndex,
}: CitationDrawerProps) {
  React.useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open || citations.length === 0) return null;

  const activeCitation = citations[selectedIndex] ?? citations[0];

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/35 backdrop-blur-[1px]">
      <div className="fixed inset-0" onClick={onClose} />
      <aside
        role="dialog"
        aria-modal="true"
        aria-label="Source Citation Inspector"
        className="relative z-10 flex h-full w-full max-w-md flex-col border-l border-slate-200 bg-white shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
          <div className="flex items-center gap-2">
            <BookOpen className="h-4 w-4 text-indigo-600" />
            <h2 className="text-sm font-semibold text-slate-900">
              Verified Source Citation [{selectedIndex + 1}]
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
            aria-label="Close citation drawer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          {/* Active Citation Details */}
          <div className="rounded-xl border border-indigo-100 bg-indigo-50/40 p-4">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-start gap-2.5">
                <FileText className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600" />
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">
                    {activeCitation.title}
                  </h3>
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                    {activeCitation.page_number !== undefined &&
                    activeCitation.page_number !== null ? (
                      <Badge variant="default">
                        Page {activeCitation.page_number}
                      </Badge>
                    ) : null}
                    {activeCitation.section_title ? (
                      <Badge variant="outline">
                        <Layers className="h-3 w-3 text-slate-400" />
                        {activeCitation.section_title}
                      </Badge>
                    ) : null}
                    {activeCitation.score !== undefined ? (
                      <Badge variant="success">
                        Score {(activeCitation.score * 100).toFixed(0)}%
                      </Badge>
                    ) : null}
                  </div>
                </div>
              </div>
            </div>

            <div className="mt-4 rounded-lg border border-slate-200 bg-white p-3.5">
              <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Grounded Chunk Excerpt
              </div>
              <p className="whitespace-pre-wrap text-xs leading-relaxed text-slate-700">
                {activeCitation.snippet}
              </p>
            </div>

            <div className="mt-3 flex items-center gap-3 text-[11px] text-slate-400">
              <span className="inline-flex items-center gap-1 font-mono">
                <Hash className="h-3 w-3" />
                chunk:{activeCitation.chunk_id.slice(0, 8)}
              </span>
              <span className="font-mono">
                doc:{activeCitation.doc_id.slice(0, 8)}
              </span>
            </div>
          </div>

          {/* All Citations List */}
          <div>
            <div className="mb-2 text-xs font-semibold text-slate-600">
              All Sources ({citations.length})
            </div>
            <div className="space-y-2">
              {citations.map((cit, idx) => {
                const isSelected = idx === selectedIndex;
                return (
                  <button
                    key={`${cit.chunk_id}-${idx}`}
                    type="button"
                    onClick={() => onSelectIndex(idx)}
                    className={cn(
                      "w-full rounded-xl border p-3 text-left transition-colors",
                      isSelected
                        ? "border-indigo-400 bg-indigo-50/50"
                        : "border-slate-200 bg-white hover:bg-slate-50",
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-900">
                        <span className="mr-1.5 inline-flex h-5 w-5 items-center justify-center rounded bg-indigo-100 text-[11px] font-bold text-indigo-700">
                          {idx + 1}
                        </span>
                        {cit.title}
                      </span>
                      {cit.page_number !== undefined &&
                      cit.page_number !== null ? (
                        <span className="text-[11px] text-slate-500">
                          p.{cit.page_number}
                        </span>
                      ) : null}
                    </div>
                    {cit.section_title ? (
                      <div className="mt-1 text-[11px] text-slate-500">
                        {cit.section_title}
                      </div>
                    ) : null}
                    <p className="mt-1.5 line-clamp-2 text-xs text-slate-600">
                      {cit.snippet}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </aside>
    </div>
  );
}
