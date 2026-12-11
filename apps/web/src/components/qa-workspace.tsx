"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  Bell,
  Globe,
  Inbox,
  Lock,
  Sparkles,
  Upload,
  Zap,
} from "lucide-react";
import { InnovationFeedPanel } from "@/components/innovation-feed-panel";
import { UploadDocumentModal } from "@/components/upload-document-modal";
import { WorkspaceShell } from "@/components/workspace-shell";
import { useWorkspace } from "@/contexts/workspace-context";
import { documentsApi } from "@/lib/api";
import { cn } from "@/lib/utils";
import type { DocumentOut } from "@/types/api";

const DEFAULT_BAR_HEIGHTS = [24, 38, 52, 74, 92, 46, 62, 34, 68, 42, 30];

export function QAWorkspace() {
  const router = useRouter();
  const {
    activeTeam,
    pendingInboxCount,
    sseConnected,
    openChatbot,
    subscribeNotifications,
  } = useWorkspace();

  const [uploadOpen, setUploadOpen] = React.useState(false);
  const [teamDocs, setTeamDocs] = React.useState<DocumentOut[]>([]);
  const [summaryFilter, setSummaryFilter] = React.useState<
    "all" | "public" | "private"
  >("all");

  const loadCorpusMetrics = React.useCallback(async () => {
    if (!activeTeam) {
      setTeamDocs([]);
      return;
    }
    try {
      const res = await documentsApi.list({ teamId: activeTeam.id, limit: 100 });
      setTeamDocs(res.documents);
    } catch {
      // Keep UI graceful if API unreachable
    }
  }, [activeTeam]);

  React.useEffect(() => {
    void loadCorpusMetrics();
  }, [loadCorpusMetrics]);

  React.useEffect(() => {
    const unsubscribe = subscribeNotifications((event) => {
      if (
        event.type === "document_status_changed" ||
        event.type === "feed_post_adopted"
      ) {
        void loadCorpusMetrics();
      }
    });
    return unsubscribe;
  }, [subscribeNotifications, loadCorpusMetrics]);

  const totalDocs = teamDocs.length;
  const readyDocs = teamDocs.filter((d) => d.status === "READY").length;
  const readyPct = totalDocs > 0 ? Math.round((readyDocs / totalDocs) * 100) : 0;
  const publicDocs = teamDocs.filter((d) => d.visibility === "public");
  const privateDocs = teamDocs.filter((d) => d.visibility === "private");

  const filteredSummaryDocs =
    summaryFilter === "public"
      ? publicDocs
      : summaryFilter === "private"
        ? privateDocs
        : teamDocs;

  const totalChunks = filteredSummaryDocs.reduce(
    (sum, doc) => sum + (doc.chunk_count ?? 0),
    0,
  );

  const barHeights = React.useMemo(() => {
    if (filteredSummaryDocs.length === 0) return DEFAULT_BAR_HEIGHTS;
    const maxChunks = Math.max(
      1,
      ...filteredSummaryDocs.map((d) => d.chunk_count || 1),
    );
    return Array.from({ length: 11 }, (_, idx) => {
      const doc = filteredSummaryDocs[idx];
      if (!doc) return 14 + ((idx * 11) % 24);
      return Math.max(18, Math.round(((doc.chunk_count || 1) / maxChunks) * 92));
    });
  }, [filteredSummaryDocs]);

  const publicArcPct =
    totalDocs > 0 ? Math.max(0.15, publicDocs.length / totalDocs) : 0.62;
  const privateArcPct =
    totalDocs > 0 ? Math.max(0.12, privateDocs.length / totalDocs) : 0.38;

  return (
    <WorkspaceShell onUploadClick={() => setUploadOpen(true)}>
      <div className="flex flex-1 flex-col justify-between gap-5 lg:gap-6">
        {/* TOP BENTO GRID: Left Hero + Actions | Right Team Innovation Feed */}
        <div className="grid flex-1 grid-cols-1 items-stretch gap-5 lg:grid-cols-[1.02fr_0.98fr] lg:gap-6">
          {/* Left Column */}
          <div className="flex flex-col justify-between gap-4 sm:gap-5">
            {/* Top Status Strip + Hero Headline */}
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex items-center gap-2 rounded-full bg-white/85 px-3 py-1 text-[11px] font-medium text-[#52525B] shadow-sm">
                  <span
                    className={cn(
                      "h-2 w-2 rounded-full",
                      sseConnected ? "bg-emerald-500" : "bg-amber-400",
                    )}
                  />
                  <span>
                    {activeTeam ? activeTeam.name : "Team Workspace"} · OpenFGA
                    PEP
                  </span>
                </div>

                <div className="hidden items-center gap-2 lg:flex">
                  <button
                    type="button"
                    onClick={() => openChatbot()}
                    disabled={!activeTeam}
                    className="inline-flex h-9 items-center gap-1.5 rounded-full bg-gradient-to-r from-[#F06846] to-[#DF5230] px-4 text-xs font-semibold text-white shadow-[0_8px_20px_-4px_rgba(232,93,63,0.45)] transition-all hover:brightness-105 disabled:opacity-50"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>AI Chatbot</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => router.push("/requests")}
                    aria-label={`Approvals Inbox (${pendingInboxCount} pending)`}
                    className="relative inline-flex h-9 w-9 items-center justify-center rounded-full bg-white text-[#141415] shadow-sm transition-shadow hover:shadow-md"
                    title="Approvals Inbox"
                  >
                    <Bell className="h-4 w-4" />
                    {pendingInboxCount > 0 ? (
                      <span className="absolute -right-0.5 -top-0.5 inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#E85D3F] px-1 text-[9px] font-bold text-white">
                        {pendingInboxCount > 99 ? "99+" : pendingInboxCount}
                      </span>
                    ) : null}
                  </button>
                </div>
              </div>

              <h1 className="text-3xl font-semibold leading-[1.12] tracking-tight text-[#141415] sm:text-[38px]">
                Let&apos;s explore
                <br />
                your team&apos;s docs!
              </h1>
            </div>

            {/* Corpus Progress Card */}
            <div className="rounded-[22px] bg-[#E7E7E9] p-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-[15px] font-semibold leading-snug text-[#141415]">
                    {totalDocs > 0
                      ? `You have ${readyPct}% of team docs ready`
                      : "Corpus Ready & PEP Active"}
                  </h2>
                  <p className="mt-0.5 text-xs text-[#71717A]">
                    {totalDocs > 0
                      ? `${readyDocs} indexed in Qdrant Hybrid + Neo4j Graph`
                      : "Upload PDF, DOCX, Markdown, or TXT to begin"}
                  </p>
                </div>
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#F26B48] to-[#D94E2E] text-white shadow-[0_8px_18px_-4px_rgba(232,93,63,0.55)]">
                  <Zap className="h-4 w-4 fill-current" />
                </div>
              </div>

              <div className="mt-4 flex h-9 items-center justify-between gap-3 rounded-full bg-[#D8D8DC] p-1">
                <div
                  className="h-full rounded-full bg-white shadow-sm transition-all duration-500"
                  style={{
                    width: `${totalDocs > 0 ? Math.max(16, readyPct) : 22}%`,
                  }}
                />
                <div className="shrink-0 pr-3 text-xs tabular-nums">
                  <span className="font-semibold text-[#141415]">
                    {readyDocs}
                  </span>
                  <span className="text-[#71717A]">/{totalDocs}</span>
                </div>
              </div>
            </div>

            {/* 5 Circular Quick-Action Pill Tiles */}
            <div className="grid grid-cols-5 gap-1.5 sm:gap-2.5">
              {[
                {
                  label: "Ask AI",
                  icon: Sparkles,
                  onClick: () => openChatbot(),
                },
                {
                  label: "Upload",
                  icon: Upload,
                  onClick: () => setUploadOpen(true),
                },
                {
                  label: "Public",
                  icon: Globe,
                  onClick: () => router.push("/documents?visibility=public"),
                },
                {
                  label: "Private",
                  icon: Lock,
                  onClick: () => router.push("/documents?visibility=private"),
                },
                {
                  label: "Inbox",
                  icon: Inbox,
                  onClick: () => router.push("/requests"),
                },
              ].map((tile) => {
                const Icon = tile.icon;
                return (
                  <button
                    key={tile.label}
                    type="button"
                    onClick={tile.onClick}
                    className="group flex flex-col items-center gap-2 rounded-[24px] bg-[#E9E9EB] p-2 shadow-sm transition-all hover:bg-white hover:shadow-md sm:p-2.5"
                  >
                    <span className="flex h-10 w-10 items-center justify-center rounded-full bg-white text-[#18181B] shadow-sm transition-transform group-hover:scale-105 sm:h-11 sm:w-11">
                      <Icon className="h-4 w-4" />
                    </span>
                    <span className="text-[11px] font-medium text-[#3F3F46]">
                      {tile.label}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right Column — Live Cross-Team Innovation Feed */}
          <InnovationFeedPanel
            onDocumentAdopted={() => void loadCorpusMetrics()}
          />
        </div>

        {/* BOTTOM FULL-WIDTH SUMMARY BENTO ROW */}
        <section aria-label="Workspace Summary">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-xl font-semibold tracking-tight text-[#141415]">
              Summary
            </h2>

            <div
              role="tablist"
              aria-label="Summary visibility scope"
              className="inline-flex items-center rounded-full bg-[#E8E8EB] p-1 text-xs"
            >
              {(
                [
                  { key: "all", label: "All" },
                  { key: "public", label: "Public" },
                  { key: "private", label: "Private" },
                ] as const
              ).map((item) => (
                <button
                  key={item.key}
                  type="button"
                  role="tab"
                  aria-selected={summaryFilter === item.key}
                  onClick={() => setSummaryFilter(item.key)}
                  className={cn(
                    "rounded-full px-3.5 py-1 font-medium transition-all",
                    summaryFilter === item.key
                      ? "bg-white text-[#141415] shadow-sm"
                      : "text-[#71717A] hover:text-[#141415]",
                  )}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          <div className="mt-3 grid grid-cols-1 gap-4 md:grid-cols-[1.15fr_1.35fr_0.9fr]">
            {/* Card 1: Dual Concentric Arcs + Nested White Card */}
            <div className="flex items-center gap-3 rounded-[22px] bg-[#E8E8EA] p-3">
              <div className="relative flex h-24 w-24 shrink-0 items-center justify-center">
                <svg
                  width="96"
                  height="96"
                  viewBox="0 0 96 96"
                  className="-rotate-90"
                  aria-hidden="true"
                >
                  <circle
                    cx="48"
                    cy="48"
                    r="38"
                    fill="none"
                    stroke="#D6D6DA"
                    strokeWidth="8"
                  />
                  <circle
                    cx="48"
                    cy="48"
                    r="38"
                    fill="none"
                    stroke="#18181B"
                    strokeWidth="8"
                    strokeLinecap="round"
                    strokeDasharray={`${Math.round(238.7 * publicArcPct)} 238.7`}
                  />
                  <circle
                    cx="48"
                    cy="48"
                    r="26"
                    fill="none"
                    stroke="#D6D6DA"
                    strokeWidth="8"
                  />
                  <circle
                    cx="48"
                    cy="48"
                    r="26"
                    fill="none"
                    stroke="#E85D3F"
                    strokeWidth="8"
                    strokeLinecap="round"
                    strokeDasharray={`${Math.round(163.3 * privateArcPct)} 163.3`}
                  />
                </svg>
              </div>

              <div className="flex-1 space-y-2.5 rounded-[18px] bg-white p-3.5 shadow-sm">
                <div
                  className={cn(
                    "flex items-center gap-2 transition-opacity",
                    summaryFilter === "public" ? "opacity-40" : "opacity-100",
                  )}
                >
                  <span className="h-2 w-2 shrink-0 rounded-full bg-[#E85D3F]" />
                  <div>
                    <div className="text-[11px] text-[#71717A]">
                      Private Docs
                    </div>
                    <div className="text-sm font-semibold tabular-nums text-[#141415]">
                      {privateDocs.length}
                      <span className="text-xs font-normal text-[#71717A]">
                        /{totalDocs} files
                      </span>
                    </div>
                  </div>
                </div>
                <div
                  className={cn(
                    "flex items-center gap-2 transition-opacity",
                    summaryFilter === "private" ? "opacity-40" : "opacity-100",
                  )}
                >
                  <span className="h-2 w-2 shrink-0 rounded-full bg-[#18181B]" />
                  <div>
                    <div className="text-[11px] text-[#71717A]">
                      Public Docs
                    </div>
                    <div className="text-sm font-semibold tabular-nums text-[#141415]">
                      {publicDocs.length}
                      <span className="text-xs font-normal text-[#71717A]">
                        /{totalDocs} files
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Card 2: Indexed Chunks + 11 Vertical Pill-Bar Tracks */}
            <div className="flex items-center justify-between gap-4 rounded-[22px] bg-white p-4 shadow-[0_8px_24px_-8px_rgba(0,0,0,0.06)]">
              <div className="min-w-0">
                <div className="text-xs font-medium text-[#71717A]">
                  Indexed Chunks
                </div>
                <div className="mt-1 text-2xl font-semibold tabular-nums tracking-tight text-[#141415]">
                  {totalChunks.toLocaleString()}
                </div>
              </div>

              <div
                className="flex h-20 items-end gap-1.5"
                aria-label="Document chunk distribution"
              >
                {barHeights.map((pct, idx) => (
                  <div
                    key={idx}
                    className="flex h-full w-2 items-end overflow-hidden rounded-full bg-[#E4E4E7]"
                  >
                    <div
                      className="w-full rounded-full bg-[#141415] transition-all duration-500"
                      style={{ height: `${pct}%` }}
                    />
                  </div>
                ))}
              </div>
            </div>

            {/* Card 3: Dark Charcoal Graph Card */}
            <button
              type="button"
              onClick={() => router.push("/requests")}
              className="flex flex-col justify-between rounded-[22px] bg-gradient-to-br from-[#525255] via-[#3A3A3D] to-[#262628] p-4 text-left text-white shadow-[0_14px_32px_-10px_rgba(0,0,0,0.28)] transition-transform hover:-translate-y-0.5"
            >
              <svg
                viewBox="0 0 120 44"
                className="h-11 w-full overflow-visible"
                aria-hidden="true"
              >
                <polyline
                  fill="none"
                  stroke="#E85D3F"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  points="6,26 24,10 56,10 86,28 112,20 98,10 66,24 38,34 6,26"
                />
              </svg>

              <div>
                <div className="text-[11px] text-white/70">
                  Pending Approvals
                </div>
                <div className="mt-0.5 text-xl font-semibold tabular-nums">
                  {pendingInboxCount}{" "}
                  <span className="text-xs font-normal text-white/65">
                    requests
                  </span>
                </div>
              </div>
            </button>
          </div>
        </section>
      </div>

      <UploadDocumentModal
        open={uploadOpen}
        onOpenChange={setUploadOpen}
        onUploaded={() => void loadCorpusMetrics()}
      />
    </WorkspaceShell>
  );
}
