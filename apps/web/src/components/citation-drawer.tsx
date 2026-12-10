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
    <div className="fixed inset-0 z-[60] flex justify-end bg-black/55">
      <div className="fixed inset-0" onClick={onClose} />
      <aside
        role="dialog"
        aria-modal="true"
        aria-label="Source Citation Inspector"
        className="relative z-10 flex h-full w-full max-w-md flex-col border-l-2 border-black bg-[#FFFDF7] shadow-[-6px_0px_0px_0px_#000]"
      >
        <div className="flex shrink-0 items-center justify-between border-b-2 border-black bg-white px-5 py-4">
          <div className="flex items-center gap-2">
            <span className="border-2 border-black bg-[#70E1FF] p-1">
              <BookOpen className="h-4 w-4 text-black" />
            </span>
            <h2 className="text-sm font-black uppercase tracking-tight text-black">
              Verified Citation [{selectedIndex + 1}]
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="border-2 border-black bg-white p-1.5 text-black shadow-[2px_2px_0px_0px_#000] hover:bg-[#FF6B6B]"
            aria-label="Close citation drawer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          {/* Active Citation Details */}
          <div className="border-2 border-black bg-white p-4 shadow-[4px_4px_0px_0px_#000]">
            <div className="flex items-start gap-2.5">
              <FileText className="mt-0.5 h-4 w-4 shrink-0 text-black" />
              <div className="min-w-0 flex-1">
                <h3 className="text-sm font-black text-black">
                  {activeCitation.title}
                </h3>
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  {activeCitation.page_number !== undefined &&
                  activeCitation.page_number !== null ? (
                    <Badge variant="info">
                      Page {activeCitation.page_number}
                    </Badge>
                  ) : null}
                  {activeCitation.section_title ? (
                    <Badge variant="outline">
                      <Layers className="h-3 w-3" />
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

            <div className="mt-4 border-2 border-black bg-[#FFFDF7] p-3.5">
              <div className="mb-1.5 font-mono text-[10px] font-bold uppercase tracking-wider text-neutral-600">
                Grounded Chunk Excerpt
              </div>
              <p className="whitespace-pre-wrap text-xs font-medium leading-relaxed text-neutral-900">
                {activeCitation.snippet}
              </p>
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-3 font-mono text-[10px] font-bold text-neutral-600">
              <span className="inline-flex items-center gap-1">
                <Hash className="h-3 w-3" />
                chunk:{activeCitation.chunk_id.slice(0, 8)}
              </span>
              <span>doc:{activeCitation.doc_id.slice(0, 8)}</span>
            </div>
          </div>

          {/* All Citations List */}
          <div>
            <div className="mb-2.5 font-mono text-[11px] font-bold uppercase tracking-wider text-black">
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
                      "w-full border-2 border-black p-3 text-left transition-all",
                      isSelected
                        ? "bg-[#70E1FF] shadow-[3px_3px_0px_0px_#000]"
                        : "bg-white hover:bg-[#FFF9D6] hover:shadow-[2px_2px_0px_0px_#000]",
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-xs font-bold text-black">
                        <span className="mr-1.5 inline-flex h-5 w-5 items-center justify-center border-2 border-black bg-[#FFE500] font-mono text-[10px] font-black text-black">
                          {idx + 1}
                        </span>
                        {cit.title}
                      </span>
                      {cit.page_number !== undefined &&
                      cit.page_number !== null ? (
                        <span className="shrink-0 font-mono text-[10px] font-bold text-black">
                          p.{cit.page_number}
                        </span>
                      ) : null}
                    </div>
                    {cit.section_title ? (
                      <div className="mt-1 truncate font-mono text-[10px] font-semibold text-neutral-700">
                        {cit.section_title}
                      </div>
                    ) : null}
                    <p className="mt-1.5 line-clamp-2 text-xs text-neutral-800">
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
