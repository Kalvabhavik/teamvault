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
    <div className="fixed inset-0 z-[60] flex justify-end bg-black/40 backdrop-blur-sm">
      <div className="fixed inset-0" onClick={onClose} />
      <aside
        role="dialog"
        aria-modal="true"
        aria-label="Source Citation Inspector"
        className="relative z-10 flex h-full w-full max-w-md flex-col rounded-l-[28px] border-l border-white/80 bg-[#F3F3F4] shadow-[-20px_0_50px_-15px_rgba(0,0,0,0.25)]"
      >
        <div className="flex shrink-0 items-center justify-between border-b border-black/[0.06] bg-white/80 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-gradient-to-br from-[#F26B48] to-[#D94E2E] text-white shadow-sm">
              <BookOpen className="h-4 w-4" />
            </span>
            <h2 className="text-sm font-semibold text-[#141415]">
              Verified Source Citation [{selectedIndex + 1}]
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full bg-[#E9E9EB] p-1.5 text-[#52525B] transition-colors hover:bg-[#D8D8DC] hover:text-[#141415]"
            aria-label="Close citation drawer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          {/* Active Citation Details */}
          <div className="rounded-[22px] bg-white p-4 shadow-[0_8px_24px_-8px_rgba(0,0,0,0.08)]">
            <div className="flex items-start gap-2.5">
              <FileText className="mt-0.5 h-4 w-4 shrink-0 text-[#E85D3F]" />
              <div className="min-w-0 flex-1">
                <h3 className="text-sm font-semibold text-[#141415]">
                  {activeCitation.title}
                </h3>
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  {activeCitation.page_number !== undefined &&
                  activeCitation.page_number !== null ? (
                    <Badge variant="default">
                      Page {activeCitation.page_number}
                    </Badge>
                  ) : null}
                  {activeCitation.section_title ? (
                    <Badge variant="outline">
                      <Layers className="h-3 w-3 text-[#71717A]" />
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

            <div className="mt-4 rounded-2xl bg-[#F3F3F4] p-3.5">
              <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#71717A]">
                Grounded Chunk Excerpt
              </div>
              <p className="whitespace-pre-wrap text-xs leading-relaxed text-[#27272A]">
                {activeCitation.snippet}
              </p>
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-3 font-mono text-[11px] text-[#71717A]">
              <span className="inline-flex items-center gap-1">
                <Hash className="h-3 w-3" />
                chunk:{activeCitation.chunk_id.slice(0, 8)}
              </span>
              <span>doc:{activeCitation.doc_id.slice(0, 8)}</span>
            </div>
          </div>

          {/* All Citations List */}
          <div>
            <div className="mb-2.5 text-xs font-semibold text-[#52525B]">
              All Sources ({citations.length})
            </div>
            <div className="space-y-2.5">
              {citations.map((cit, idx) => {
                const isSelected = idx === selectedIndex;
                return (
                  <button
                    key={`${cit.chunk_id}-${idx}`}
                    type="button"
                    onClick={() => onSelectIndex(idx)}
                    className={cn(
                      "w-full rounded-[18px] p-3.5 text-left transition-all",
                      isSelected
                        ? "bg-white ring-2 ring-[#E85D3F] shadow-md"
                        : "bg-white/80 hover:bg-white hover:shadow-sm",
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-xs font-semibold text-[#141415]">
                        <span className="mr-2 inline-flex h-5 w-5 items-center justify-center rounded-full bg-[#E85D3F] text-[10px] font-bold text-white">
                          {idx + 1}
                        </span>
                        {cit.title}
                      </span>
                      {cit.page_number !== undefined &&
                      cit.page_number !== null ? (
                        <span className="shrink-0 text-[11px] text-[#71717A]">
                          p.{cit.page_number}
                        </span>
                      ) : null}
                    </div>
                    {cit.section_title ? (
                      <div className="mt-1 truncate text-[11px] text-[#71717A]">
                        {cit.section_title}
                      </div>
                    ) : null}
                    <p className="mt-1.5 line-clamp-2 text-xs text-[#52525B]">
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
