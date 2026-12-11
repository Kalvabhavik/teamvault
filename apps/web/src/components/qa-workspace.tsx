"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  Bell,
  CheckCircle2,
  Clock,
  Globe,
  Inbox,
  KeyRound,
  Loader2,
  Lock,
  RefreshCw,
  Send,
  ShieldAlert,
  Sparkles,
  Upload,
  Zap,
} from "lucide-react";
import { WorkspaceShell } from "@/components/workspace-shell";
import { UploadDocumentModal } from "@/components/upload-document-modal";
import { CitationDrawer } from "@/components/citation-drawer";
import { MarkdownAnswer } from "@/components/markdown-answer";
import { Badge, type BadgeVariant } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useWorkspace } from "@/contexts/workspace-context";
import {
  accessRequestsApi,
  ApiClientError,
  documentsApi,
  streamQaQuery,
} from "@/lib/api";
import { cn } from "@/lib/utils";
import type {
  CitationItem,
  CRAGGrade,
  DocumentOut,
  LockedDocumentItem,
  LockedRequestStatus,
  PipelineStage,
  QACragMetaEvent,
} from "@/types/api";

interface QaTurn {
  id: string;
  teamId: string;
  query: string;
  autoRerunForTitle?: string;
  isStreaming: boolean;
  currentStage: PipelineStage | null;
  visitedStages: PipelineStage[];
  statusMessage: string;
  answer: string;
  citations: CitationItem[];
  lockedDocuments: LockedDocumentItem[];
  cragMeta: QACragMetaEvent | null;
  errorMessage: string | null;
  finishedAt: string | null;
}

const PIPELINE_STEPS: { key: PipelineStage; label: string }[] = [
  { key: "decomposing", label: "Decomposing" },
  { key: "authorizing", label: "Authorizing" },
  { key: "retrieving", label: "Retrieving" },
  { key: "reranking", label: "Reranking" },
  { key: "grading", label: "CRAG" },
  { key: "rewriting", label: "Rewriting" },
  { key: "synthesizing", label: "Synthesizing" },
];

const STARTER_QUESTIONS = [
  "What is the CS-301 grading breakdown?",
  "What is the waiver code in Prof. Rao's private grading rubric?",
  "Explain the Transactional Outbox and CRAG topics",
];

const CRAG_BADGE_MAP: Record<
  CRAGGrade,
  { variant: BadgeVariant; label: string }
> = {
  CORRECT: { variant: "success", label: "CRAG: CORRECT" },
  AMBIGUOUS: { variant: "warning", label: "CRAG: AMBIGUOUS" },
  INSUFFICIENT: { variant: "danger", label: "CRAG: INSUFFICIENT" },
};

const REQUEST_STATUS_BADGE: Record<
  LockedRequestStatus,
  { variant: BadgeVariant; label: string }
> = {
  NONE: { variant: "secondary", label: "NONE" },
  PENDING: { variant: "warning", label: "PENDING" },
  APPROVED: { variant: "success", label: "APPROVED" },
  DENIED: { variant: "danger", label: "DENIED" },
};

const DEFAULT_BAR_HEIGHTS = [18, 28, 42, 68, 92, 54, 78, 36, 24, 16, 14];

function MiniScoreRing({ score }: { score: number }) {
  const pct = Math.max(0.15, Math.min(1, score));
  const r = 13;
  const circ = 2 * Math.PI * r;
  const dash = circ * pct;

  return (
    <svg
      width="34"
      height="34"
      viewBox="0 0 34 34"
      className="shrink-0 -rotate-90"
      aria-hidden="true"
    >
      <circle
        cx="17"
        cy="17"
        r={r}
        fill="none"
        stroke="#E4E4E7"
        strokeWidth="3.5"
      />
      <circle
        cx="17"
        cy="17"
        r={r}
        fill="none"
        stroke="#E85D3F"
        strokeWidth="3.5"
        strokeLinecap="round"
        strokeDasharray={`${dash} ${circ}`}
      />
    </svg>
  );
}

export function QAWorkspace() {
  const router = useRouter();
  const {
    activeTeam,
    pendingInboxCount,
    sseConnected,
    subscribeNotifications,
    pushToast,
  } = useWorkspace();

  const [queryInput, setQueryInput] = React.useState("");
  const [turns, setTurns] = React.useState<QaTurn[]>([]);
  const [uploadOpen, setUploadOpen] = React.useState(false);

  // Team Corpus Summary Data
  const [teamDocs, setTeamDocs] = React.useState<DocumentOut[]>([]);
  const [summaryFilter, setSummaryFilter] = React.useState<
    "all" | "public" | "private"
  >("all");

  // Citation drawer state
  const [drawerCitations, setDrawerCitations] = React.useState<CitationItem[]>(
    [],
  );
  const [drawerIndex, setDrawerIndex] = React.useState(0);
  const [drawerOpen, setDrawerOpen] = React.useState(false);

  const [reasons, setReasons] = React.useState<Record<string, string>>({});
  const [requestingMap, setRequestingMap] = React.useState<
    Record<string, boolean>
  >({});

  const abortRef = React.useRef<AbortController | null>(null);
  const turnsRef = React.useRef<QaTurn[]>([]);
  turnsRef.current = turns;

  const autoRerunHandledRef = React.useRef<Set<string>>(new Set());
  const chatScrollRef = React.useRef<HTMLDivElement | null>(null);

  const loadCorpusMetrics = React.useCallback(async () => {
    if (!activeTeam) {
      setTeamDocs([]);
      return;
    }
    try {
      const res = await documentsApi.list({
        teamId: activeTeam.id,
        limit: 100,
      });
      setTeamDocs(res.documents);
    } catch {
      // Keep existing state if offline/transient
    }
  }, [activeTeam]);

  React.useEffect(() => {
    void loadCorpusMetrics();
  }, [loadCorpusMetrics]);

  const updateTurn = React.useCallback(
    (turnId: string, updater: (prev: QaTurn) => QaTurn) => {
      setTurns((prev) =>
        prev.map((turn) => (turn.id === turnId ? updater(turn) : turn)),
      );
    },
    [],
  );

  const runQuery = React.useCallback(
    async (
      queryText: string,
      options?: { autoRerunForTitle?: string },
    ) => {
      if (!activeTeam) return;
      const trimmed = queryText.trim();
      if (!trimmed) return;

      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      const turnId = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const initialTurn: QaTurn = {
        id: turnId,
        teamId: activeTeam.id,
        query: trimmed,
        autoRerunForTitle: options?.autoRerunForTitle,
        isStreaming: true,
        currentStage: "decomposing",
        visitedStages: ["decomposing"],
        statusMessage: "Starting permission-aware retrieval...",
        answer: "",
        citations: [],
        lockedDocuments: [],
        cragMeta: null,
        errorMessage: null,
        finishedAt: null,
      };

      setTurns((prev) => [...prev, initialTurn]);

      try {
        await streamQaQuery(
          { team_id: activeTeam.id, query: trimmed, top_k: 6 },
          {
            onStatus: (evt) => {
              updateTurn(turnId, (t) => ({
                ...t,
                currentStage: evt.stage,
                visitedStages: t.visitedStages.includes(evt.stage)
                  ? t.visitedStages
                  : [...t.visitedStages, evt.stage],
                statusMessage: evt.message,
              }));
            },
            onToken: (evt) => {
              updateTurn(turnId, (t) => ({
                ...t,
                answer: t.answer + evt.text,
              }));
            },
            onCitations: (evt) => {
              updateTurn(turnId, (t) => ({
                ...t,
                citations: evt.citations ?? [],
              }));
            },
            onLockedDocuments: (evt) => {
              updateTurn(turnId, (t) => ({
                ...t,
                lockedDocuments: evt.locked_documents ?? [],
              }));
            },
            onCragMeta: (evt) => {
              updateTurn(turnId, (t) => ({
                ...t,
                cragMeta: evt,
              }));
            },
            onDone: (evt) => {
              updateTurn(turnId, (t) => ({
                ...t,
                isStreaming: false,
                finishedAt: evt.finished_at,
              }));
            },
            onError: (evt) => {
              updateTurn(turnId, (t) => ({
                ...t,
                isStreaming: false,
                errorMessage: `${evt.code}: ${evt.message}`,
              }));
            },
          },
          controller.signal,
        );

        updateTurn(turnId, (t) =>
          t.isStreaming ? { ...t, isStreaming: false } : t,
        );
      } catch (err) {
        if ((err as Error)?.name === "AbortError") {
          updateTurn(turnId, (t) => ({ ...t, isStreaming: false }));
          return;
        }
        const msg =
          err instanceof ApiClientError
            ? err.message
            : "Failed to execute Q&A stream.";
        updateTurn(turnId, (t) => ({
          ...t,
          isStreaming: false,
          errorMessage: msg,
        }));
      }
    },
    [activeTeam, updateTurn],
  );

  React.useEffect(() => {
    const unsubscribe = subscribeNotifications((event) => {
      if (event.type === "document_status_changed") {
        void loadCorpusMetrics();
        return;
      }
      if (event.type !== "access_request_decided") return;
      const decision = event.data;

      setTurns((prev) =>
        prev.map((turn) => ({
          ...turn,
          lockedDocuments: turn.lockedDocuments.map((doc) =>
            doc.doc_id === decision.doc_id
              ? { ...doc, request_status: decision.status }
              : doc,
          ),
        })),
      );

      if (decision.status !== "APPROVED") return;

      const dedupKey = `${decision.request_id}:${decision.doc_id}`;
      if (autoRerunHandledRef.current.has(dedupKey)) return;

      const matchingTurn = [...turnsRef.current]
        .reverse()
        .find(
          (t) =>
            t.teamId === activeTeam?.id &&
            t.lockedDocuments.some((d) => d.doc_id === decision.doc_id),
        );

      if (matchingTurn) {
        autoRerunHandledRef.current.add(dedupKey);
        pushToast({
          title: "Permission granted — re-running query",
          description: `Streaming updated answer with "${decision.doc_title}".`,
          tone: "success",
        });
        void runQuery(matchingTurn.query, {
          autoRerunForTitle: decision.doc_title,
        });
      }
    });

    return unsubscribe;
  }, [
    subscribeNotifications,
    activeTeam?.id,
    runQuery,
    pushToast,
    loadCorpusMetrics,
  ]);

  const activeTurns = turns.filter((t) => t.teamId === activeTeam?.id);
  const lastActiveTurn = activeTurns[activeTurns.length - 1];
  const lastTurnStreaming = lastActiveTurn?.isStreaming ?? false;
  const lastTurnLockedCount = lastActiveTurn?.lockedDocuments.length ?? 0;
  const lastTurnCitationCount = lastActiveTurn?.citations.length ?? 0;

  React.useEffect(() => {
    if (chatScrollRef.current) {
      chatScrollRef.current.scrollTop = chatScrollRef.current.scrollHeight;
    }
  }, [
    activeTurns.length,
    lastTurnStreaming,
    lastTurnLockedCount,
    lastTurnCitationCount,
    lastActiveTurn?.answer.length,
  ]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!queryInput.trim()) return;
    const text = queryInput;
    setQueryInput("");
    void runQuery(text);
  };

  const handleRequestAccess = async (turnId: string, doc: LockedDocumentItem) => {
    const key = `${turnId}:${doc.doc_id}`;
    setRequestingMap((prev) => ({ ...prev, [key]: true }));
    try {
      const reason = reasons[key]?.trim() || undefined;
      const created = await accessRequestsApi.create({
        doc_id: doc.doc_id,
        reason,
      });

      const nextStatus: LockedRequestStatus =
        created.status === "APPROVED"
          ? "APPROVED"
          : created.status === "DENIED"
            ? "DENIED"
            : "PENDING";

      setTurns((prev) =>
        prev.map((turn) =>
          turn.id === turnId
            ? {
                ...turn,
                lockedDocuments: turn.lockedDocuments.map((item) =>
                  item.doc_id === doc.doc_id
                    ? { ...item, request_status: nextStatus }
                    : item,
                ),
              }
            : turn,
        ),
      );

      pushToast({
        title: "Access request sent",
        description: `Waiting for ${doc.owner_name} to review "${doc.title}".`,
        tone: "info",
      });
    } catch (err) {
      pushToast({
        title: "Request failed",
        description:
          err instanceof ApiClientError
            ? err.message
            : "Could not submit access request.",
        tone: "error",
      });
    } finally {
      setRequestingMap((prev) => ({ ...prev, [key]: false }));
    }
  };

  const openCitationDrawer = (citations: CitationItem[], idx: number) => {
    setDrawerCitations(citations);
    setDrawerIndex(idx);
    setDrawerOpen(true);
  };

  // Corpus Metrics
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

  // Build 11 bar heights from actual doc chunks or crisp default pattern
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
        {/* TOP BENTO GRID: Left Hero + Actions | Right AI Chatbot */}
        <div className="grid flex-1 grid-cols-1 items-stretch gap-5 lg:grid-cols-[1.05fr_0.95fr] lg:gap-6">
          {/* Left Column */}
          <div className="flex flex-col justify-between gap-4 sm:gap-5">
            {/* Top Status Strip + Hero Headline */}
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2">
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

                <button
                  type="button"
                  onClick={() => router.push("/requests")}
                  aria-label={`Approvals Inbox (${pendingInboxCount} pending)`}
                  className="relative hidden h-9 w-9 items-center justify-center rounded-full bg-white text-[#141415] shadow-sm transition-shadow hover:shadow-md lg:inline-flex"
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

              <h1 className="text-3xl font-semibold leading-[1.12] tracking-tight text-[#141415] sm:text-[38px]">
                Let&apos;s explore
                <br />
                your team&apos;s docs!
              </h1>
            </div>

            {/* Corpus Progress Card (mirrors Goal Progress Card) */}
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
                  onClick: () => void runQuery(STARTER_QUESTIONS[0]),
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

          {/* Right Column — Dedicated Frosted AI Chatbot Panel */}
          <div className="relative flex min-h-[430px] flex-col justify-between overflow-hidden rounded-[26px] bg-gradient-to-b from-[#DFD7D4] via-[#E5E5E7] to-[#DEDEE1] p-4 shadow-[0_12px_30px_-10px_rgba(0,0,0,0.08)] sm:p-5 lg:h-full lg:min-h-[480px] lg:max-h-[680px]">
            {/* Top Coral Radial Glow */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -top-12 left-1/2 h-40 w-64 -translate-x-1/2 rounded-full bg-[#E85D3F]/25 blur-2xl"
            />

            {/* Centered Coral Pill Header */}
            <div className="relative z-10 flex justify-center">
              <div className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-[#F06846] to-[#DF5230] px-4 py-1.5 text-xs font-semibold text-white shadow-[0_10px_24px_-4px_rgba(232,93,63,0.45)]">
                <Sparkles className="h-3.5 w-3.5" />
                <span>AI Chatbot</span>
                {lastTurnStreaming && lastActiveTurn?.currentStage ? (
                  <span className="ml-1 rounded-full bg-white/20 px-2 py-0.5 text-[10px] capitalize">
                    {lastActiveTurn.currentStage}
                  </span>
                ) : null}
              </div>
            </div>

            {/* Scrollable Chat History */}
            <div
              ref={chatScrollRef}
              className="relative z-10 my-3 flex-1 space-y-3 overflow-y-auto pr-1"
            >
              {activeTurns.length === 0 ? (
                <div className="space-y-3 pt-2">
                  <div className="max-w-[88%] rounded-[20px] bg-white px-4 py-3 text-xs leading-relaxed text-[#27272A] shadow-[0_8px_20px_-6px_rgba(0,0,0,0.08)]">
                    Ask anything across{" "}
                    <strong className="font-semibold text-[#141415]">
                      {activeTeam?.name ?? "your team"}
                    </strong>{" "}
                    documents. Private docs remain locked by OpenFGA until the
                    owner approves access.
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {STARTER_QUESTIONS.map((sample) => (
                      <button
                        key={sample}
                        type="button"
                        onClick={() => void runQuery(sample)}
                        className="rounded-full bg-white/85 px-3 py-1.5 text-left text-[11px] font-medium text-[#18181B] shadow-sm transition-all hover:bg-white hover:shadow"
                      >
                        {sample}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                activeTurns.map((turn) => {
                  const cragInfo = turn.cragMeta
                    ? CRAG_BADGE_MAP[turn.cragMeta.grade]
                    : null;

                  return (
                    <div key={turn.id} className="space-y-2.5">
                      {turn.autoRerunForTitle ? (
                        <div className="flex items-center gap-2 rounded-2xl bg-emerald-500/15 px-3 py-2 text-[11px] font-medium text-emerald-900">
                          <RefreshCw className="h-3 w-3 shrink-0" />
                          <span>
                            Approved &ldquo;{turn.autoRerunForTitle}&rdquo; —
                            re-running with unlocked context.
                          </span>
                        </div>
                      ) : null}

                      {/* Right-aligned User Bubble */}
                      <div className="flex flex-col items-end">
                        <div className="max-w-[85%] rounded-[18px] bg-[#CECED2]/90 px-4 py-2.5 text-xs font-medium leading-relaxed text-[#18181B]">
                          {turn.query}
                        </div>
                        <span className="mt-1 px-1 text-[10px] text-[#71717A]">
                          {turn.isStreaming
                            ? turn.statusMessage
                            : turn.cragMeta
                              ? `${turn.cragMeta.latency_ms}ms · ${turn.cragMeta.allowed_doc_count} docs`
                              : "Just now"}
                        </span>
                      </div>

                      {/* Compact Pipeline Progress Chips */}
                      {turn.isStreaming ? (
                        <div className="flex flex-wrap gap-1">
                          {PIPELINE_STEPS.map((step) => {
                            if (
                              step.key === "rewriting" &&
                              !turn.visitedStages.includes("rewriting")
                            ) {
                              return null;
                            }
                            const isActive =
                              turn.isStreaming && turn.currentStage === step.key;
                            const isDone =
                              turn.visitedStages.includes(step.key) &&
                              turn.currentStage !== step.key;
                            return (
                              <span
                                key={step.key}
                                className={cn(
                                  "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium",
                                  isActive
                                    ? "bg-[#E85D3F] text-white"
                                    : isDone
                                      ? "bg-white text-emerald-700"
                                      : "bg-white/60 text-[#71717A]",
                                )}
                              >
                                {isActive ? (
                                  <Loader2 className="h-2.5 w-2.5 animate-spin" />
                                ) : isDone ? (
                                  <CheckCircle2 className="h-2.5 w-2.5" />
                                ) : (
                                  <Clock className="h-2.5 w-2.5" />
                                )}
                                {step.label}
                              </span>
                            );
                          })}
                        </div>
                      ) : null}

                      {/* Left-aligned Pure White AI Bubble */}
                      <div className="max-w-[94%] rounded-[20px] bg-white px-4 py-3 shadow-[0_8px_20px_-6px_rgba(0,0,0,0.08)]">
                        {turn.errorMessage ? (
                          <div className="mb-2 flex items-start gap-2 rounded-xl bg-rose-500/12 px-3 py-2 text-xs text-rose-800">
                            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                            <span>{turn.errorMessage}</span>
                          </div>
                        ) : null}

                        {turn.answer ? (
                          <MarkdownAnswer
                            text={turn.answer}
                            citations={turn.citations}
                            onOpenCitation={(idx) =>
                              openCitationDrawer(turn.citations, idx)
                            }
                          />
                        ) : turn.isStreaming ? (
                          <span className="inline-flex items-center gap-2 text-xs text-[#71717A]">
                            <Loader2 className="h-3.5 w-3.5 animate-spin text-[#E85D3F]" />
                            Retrieving and verifying grounded sources...
                          </span>
                        ) : (
                          <span className="text-xs italic text-[#71717A]">
                            No answer text generated.
                          </span>
                        )}

                        {cragInfo || turn.cragMeta?.trace_id ? (
                          <div className="mt-2.5 flex flex-wrap items-center gap-1.5 border-t border-black/[0.06] pt-2">
                            {cragInfo ? (
                              <Badge variant={cragInfo.variant}>
                                {cragInfo.label}
                              </Badge>
                            ) : null}
                            {turn.cragMeta?.trace_id ? (
                              <span className="font-mono text-[10px] text-[#71717A]">
                                trace:{turn.cragMeta.trace_id}
                              </span>
                            ) : null}
                          </div>
                        ) : null}
                      </div>

                      {/* Mini Citation Cards (mirrors Running 120kcal / Push up 200kcal) */}
                      {turn.citations.length > 0 ? (
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                          {turn.citations.slice(0, 4).map((cit, idx) => (
                            <button
                              key={`${cit.chunk_id}-${idx}`}
                              type="button"
                              onClick={() =>
                                openCitationDrawer(turn.citations, idx)
                              }
                              className="flex items-center justify-between gap-2 rounded-[18px] bg-white p-3 text-left shadow-sm transition-all hover:shadow-md"
                            >
                              <div className="min-w-0">
                                <div className="truncate text-[11px] font-medium text-[#71717A]">
                                  Source [{idx + 1}]
                                  {cit.page_number !== undefined &&
                                  cit.page_number !== null
                                    ? ` · p.${cit.page_number}`
                                    : ""}
                                </div>
                                <div className="truncate text-xs font-semibold text-[#141415]">
                                  {cit.title}
                                </div>
                              </div>
                              <MiniScoreRing score={cit.score ?? 0.85} />
                            </button>
                          ))}
                        </div>
                      ) : null}

                      {/* Locked Private Documents Mini-Cards */}
                      {turn.lockedDocuments.length > 0 ? (
                        <div className="space-y-2">
                          <div className="flex items-center gap-1.5 px-1 text-[11px] font-semibold text-[#C84326]">
                            <ShieldAlert className="h-3.5 w-3.5" />
                            <span>
                              Locked Private Documents (
                              {turn.lockedDocuments.length})
                            </span>
                          </div>
                          {turn.lockedDocuments.map((doc) => {
                            const stateBadge =
                              REQUEST_STATUS_BADGE[doc.request_status];
                            const key = `${turn.id}:${doc.doc_id}`;
                            const isSubmitting = Boolean(requestingMap[key]);
                            const canRequest =
                              doc.request_status === "NONE" ||
                              doc.request_status === "DENIED";

                            return (
                              <div
                                key={doc.doc_id}
                                className="rounded-[18px] bg-white p-3 shadow-sm ring-1 ring-[#E85D3F]/30"
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <div className="flex min-w-0 items-center gap-2">
                                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#E85D3F]/12 text-[#E85D3F]">
                                      <Lock className="h-3.5 w-3.5" />
                                    </span>
                                    <div className="min-w-0">
                                      <div className="truncate text-xs font-semibold text-[#141415]">
                                        {doc.title}
                                      </div>
                                      <div className="text-[11px] text-[#71717A]">
                                        Owner: {doc.owner_name}
                                      </div>
                                    </div>
                                  </div>
                                  <Badge variant={stateBadge.variant}>
                                    {stateBadge.label}
                                  </Badge>
                                </div>

                                {canRequest ? (
                                  <div className="mt-2.5 flex flex-col gap-2 sm:flex-row">
                                    <Input
                                      placeholder="Optional 1-line reason"
                                      value={reasons[key] ?? ""}
                                      onChange={(e) =>
                                        setReasons((prev) => ({
                                          ...prev,
                                          [key]: e.target.value,
                                        }))
                                      }
                                      className="h-8 flex-1 rounded-full bg-[#F3F3F4] px-3 text-xs"
                                    />
                                    <Button
                                      size="sm"
                                      disabled={isSubmitting}
                                      onClick={() =>
                                        void handleRequestAccess(turn.id, doc)
                                      }
                                      className="h-8 shrink-0"
                                    >
                                      <KeyRound className="h-3 w-3" />
                                      {isSubmitting
                                        ? "Sending..."
                                        : "Request Access"}
                                    </Button>
                                  </div>
                                ) : doc.request_status === "PENDING" ? (
                                  <p className="mt-2 text-[11px] text-[#C84326]">
                                    Waiting for {doc.owner_name} — auto re-runs
                                    on approval.
                                  </p>
                                ) : null}
                              </div>
                            );
                          })}
                        </div>
                      ) : null}
                    </div>
                  );
                })
              )}
            </div>

            {/* Bottom Floating White Pill Input */}
            <form
              onSubmit={handleSubmit}
              className="relative z-10 flex items-center gap-2 rounded-full bg-white py-1.5 pl-4 pr-1.5 shadow-[0_8px_24px_-6px_rgba(0,0,0,0.12)]"
            >
              <Input
                value={queryInput}
                onChange={(e) => setQueryInput(e.target.value)}
                placeholder={
                  activeTeam
                    ? `Ask ${activeTeam.name} documents anything...`
                    : "Select a team first..."
                }
                disabled={!activeTeam}
                className="h-9 flex-1 border-0 bg-transparent px-0 text-xs shadow-none focus-visible:ring-0 sm:text-sm"
              />
              <button
                type="submit"
                disabled={!activeTeam || !queryInput.trim()}
                className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-[#18181B] px-3.5 text-xs font-semibold text-white transition-colors hover:bg-[#E85D3F] disabled:pointer-events-none disabled:opacity-40"
              >
                <Send className="h-3.5 w-3.5" />
                <span>Ask</span>
              </button>
            </form>
          </div>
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

      <CitationDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        citations={drawerCitations}
        selectedIndex={drawerIndex}
        onSelectIndex={setDrawerIndex}
      />
    </WorkspaceShell>
  );
}
