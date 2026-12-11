"use client";

import * as React from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Loader2,
  Lock,
  RefreshCw,
  Send,
  ShieldAlert,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { CitationDrawer } from "@/components/citation-drawer";
import { MarkdownAnswer } from "@/components/markdown-answer";
import { Badge, type BadgeVariant } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { useWorkspace } from "@/contexts/workspace-context";
import { accessRequestsApi, ApiClientError, streamQaQuery } from "@/lib/api";
import { cn } from "@/lib/utils";
import type {
  CitationItem,
  CRAGGrade,
  LockedDocumentItem,
  LockedRequestStatus,
  PipelineStage,
  QACragMetaEvent,
} from "@/types/api";

interface ChatTurn {
  id: string;
  teamId: string;
  query: string;
  answer: string;
  isStreaming: boolean;
  currentStage: PipelineStage | null;
  visitedStages: PipelineStage[];
  statusMessage: string;
  citations: CitationItem[];
  lockedDocuments: LockedDocumentItem[];
  cragMeta: QACragMetaEvent | null;
  errorMessage: string | null;
  finishedAt: string | null;
  autoRerunForTitle?: string;
}

const PIPELINE_STEPS: { key: PipelineStage; label: string }[] = [
  { key: "decomposing", label: "Decompose" },
  { key: "authorizing", label: "OpenFGA" },
  { key: "retrieving", label: "Hybrid" },
  { key: "reranking", label: "Rerank" },
  { key: "grading", label: "CRAG" },
  { key: "rewriting", label: "Rewrite" },
  { key: "synthesizing", label: "Synthesize" },
];

const CRAG_BADGE_MAP: Record<CRAGGrade, { variant: BadgeVariant; label: string }> =
  {
    CORRECT: { variant: "success", label: "CRAG: CORRECT" },
    AMBIGUOUS: { variant: "warning", label: "CRAG: AMBIGUOUS" },
    INSUFFICIENT: { variant: "danger", label: "CRAG: INSUFFICIENT" },
  };

const REQUEST_STATUS_BADGE: Record<
  LockedRequestStatus,
  { variant: BadgeVariant; label: string }
> = {
  NONE: { variant: "outline", label: "LOCKED" },
  PENDING: { variant: "warning", label: "PENDING" },
  APPROVED: { variant: "success", label: "APPROVED" },
  DENIED: { variant: "danger", label: "DENIED" },
};

const STARTER_QUESTIONS = [
  "What is the CS-301 grading breakdown?",
  "What is the waiver code in Prof. Rao's private grading rubric?",
  "Explain the Transactional Outbox and CRAG topics",
];

function MiniScoreRing({ score }: { score: number }) {
  const pct = Math.min(100, Math.max(15, Math.round(score * 100)));
  const r = 13;
  const c = 2 * Math.PI * r;
  const dash = (pct / 100) * c;
  return (
    <svg width="36" height="36" viewBox="0 0 36 36" className="shrink-0">
      <circle
        cx="18"
        cy="18"
        r={r}
        fill="none"
        stroke="#ECECEF"
        strokeWidth="3.5"
      />
      <circle
        cx="18"
        cy="18"
        r={r}
        fill="none"
        stroke="#E85D3F"
        strokeWidth="3.5"
        strokeDasharray={`${dash} ${c}`}
        strokeLinecap="round"
        transform="rotate(-90 18 18)"
      />
    </svg>
  );
}

export function ChatbotDrawer() {
  const {
    activeTeam,
    chatbotOpen,
    closeChatbot,
    pendingChatbotPrompt,
    clearPendingChatbotPrompt,
    subscribeNotifications,
    pushToast,
  } = useWorkspace();

  const [turns, setTurns] = React.useState<ChatTurn[]>([]);
  const [queryInput, setQueryInput] = React.useState("");
  const [reasons, setReasons] = React.useState<Record<string, string>>({});
  const [requestingMap, setRequestingMap] = React.useState<
    Record<string, boolean>
  >({});

  const [drawerOpen, setDrawerOpen] = React.useState(false);
  const [drawerCitations, setDrawerCitations] = React.useState<CitationItem[]>(
    [],
  );
  const [drawerIndex, setDrawerIndex] = React.useState(0);

  const chatScrollRef = React.useRef<HTMLDivElement>(null);
  const abortRef = React.useRef<AbortController | null>(null);
  const turnsRef = React.useRef<ChatTurn[]>([]);
  const autoRerunHandledRef = React.useRef<Set<string>>(new Set());

  React.useEffect(() => {
    turnsRef.current = turns;
  }, [turns]);

  React.useEffect(() => {
    if (!chatbotOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !drawerOpen) {
        closeChatbot();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [chatbotOpen, drawerOpen, closeChatbot]);

  const updateTurn = React.useCallback(
    (turnId: string, updater: (prev: ChatTurn) => ChatTurn) => {
      setTurns((prev) => prev.map((t) => (t.id === turnId ? updater(t) : t)));
    },
    [],
  );

  const runQuery = React.useCallback(
    async (rawQuery: string, opts?: { autoRerunForTitle?: string }) => {
      const query = rawQuery.trim();
      if (!query || !activeTeam) return;

      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      const turnId = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const initialTurn: ChatTurn = {
        id: turnId,
        teamId: activeTeam.id,
        query,
        answer: "",
        isStreaming: true,
        currentStage: "decomposing",
        visitedStages: ["decomposing"],
        statusMessage: "Analyzing query & OpenFGA permissions...",
        citations: [],
        lockedDocuments: [],
        cragMeta: null,
        errorMessage: null,
        finishedAt: null,
        autoRerunForTitle: opts?.autoRerunForTitle,
      };
      setTurns((prev) => [...prev, initialTurn]);

      try {
        await streamQaQuery(
          { team_id: activeTeam.id, query, top_k: 6 },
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
                citations: evt.citations,
              }));
            },
            onLockedDocuments: (evt) => {
              updateTurn(turnId, (t) => ({
                ...t,
                lockedDocuments: evt.locked_documents,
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
    if (chatbotOpen && pendingChatbotPrompt && activeTeam) {
      const promptToRun = pendingChatbotPrompt;
      clearPendingChatbotPrompt();
      void runQuery(promptToRun);
    }
  }, [
    chatbotOpen,
    pendingChatbotPrompt,
    activeTeam,
    clearPendingChatbotPrompt,
    runQuery,
  ]);

  React.useEffect(() => {
    const unsubscribe = subscribeNotifications((event) => {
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
  }, [subscribeNotifications, activeTeam?.id, runQuery, pushToast]);

  const activeTurns = turns.filter((t) => t.teamId === activeTeam?.id);
  const lastActiveTurn = activeTurns[activeTurns.length - 1];
  const lastTurnStreaming = lastActiveTurn?.isStreaming ?? false;

  React.useEffect(() => {
    if (chatScrollRef.current) {
      chatScrollRef.current.scrollTop = chatScrollRef.current.scrollHeight;
    }
  }, [
    activeTurns.length,
    lastTurnStreaming,
    lastActiveTurn?.lockedDocuments.length,
    lastActiveTurn?.citations.length,
    lastActiveTurn?.answer.length,
  ]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!queryInput.trim()) return;
    const text = queryInput;
    setQueryInput("");
    void runQuery(text);
  };

  const handleRequestAccess = async (
    turnId: string,
    doc: LockedDocumentItem,
  ) => {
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
        title:
          nextStatus === "APPROVED" ? "Access active" : "Access request sent",
        description: `Waiting for ${doc.owner_name} to review "${doc.title}".`,
        tone: "info",
      });
    } catch (err) {
      pushToast({
        title: "Failed to request access",
        description:
          err instanceof ApiClientError
            ? err.message
            : "Please try again shortly.",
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

  if (!chatbotOpen) return null;

  return (
    <>
      <div className="fixed inset-0 z-[60] flex justify-end bg-black/40 p-2 backdrop-blur-sm sm:p-4">
        <div className="fixed inset-0" onClick={closeChatbot} />
        <aside
          role="dialog"
          aria-modal="true"
          aria-label="AI Chatbot Drawer"
          className="relative z-10 flex h-full w-full max-w-[540px] flex-col justify-between overflow-hidden rounded-[28px] border border-white/80 bg-gradient-to-b from-[#DFD7D4] via-[#EAEAEB] to-[#DEDEE1] p-4 shadow-[-20px_0_60px_-15px_rgba(0,0,0,0.3)] sm:p-5"
        >
          {/* Top Coral Glow */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-12 left-1/2 h-40 w-72 -translate-x-1/2 rounded-full bg-[#E85D3F]/28 blur-2xl"
          />

          {/* Drawer Header */}
          <div className="relative z-10 flex items-center justify-between gap-2 pb-2">
            <div className="flex items-center gap-2">
              <div className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-[#F06846] to-[#DF5230] px-4 py-1.5 text-xs font-semibold text-white shadow-[0_10px_24px_-4px_rgba(232,93,63,0.45)]">
                <Sparkles className="h-3.5 w-3.5" />
                <span>AI Chatbot</span>
                {lastTurnStreaming && lastActiveTurn?.currentStage ? (
                  <span className="ml-1 rounded-full bg-white/20 px-2 py-0.5 text-[10px] capitalize">
                    {lastActiveTurn.currentStage}
                  </span>
                ) : null}
              </div>
              {activeTeam ? (
                <span className="hidden truncate rounded-full bg-white/80 px-3 py-1 text-[11px] font-medium text-[#3F3F46] shadow-sm sm:inline-block">
                  {activeTeam.name}
                </span>
              ) : null}
            </div>

            <div className="flex items-center gap-1.5">
              {activeTurns.length > 0 ? (
                <button
                  type="button"
                  onClick={() =>
                    setTurns((prev) =>
                      prev.filter((t) => t.teamId !== activeTeam?.id),
                    )
                  }
                  title="Clear chat history"
                  aria-label="Clear chat history"
                  className="flex h-8 w-8 items-center justify-center rounded-full bg-white/85 text-[#52525B] shadow-sm transition-colors hover:bg-white hover:text-[#141415]"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              ) : null}
              <button
                type="button"
                onClick={closeChatbot}
                aria-label="Close AI Chatbot drawer"
                className="flex h-8 w-8 items-center justify-center rounded-full bg-white/90 text-[#52525B] shadow-sm transition-colors hover:bg-white hover:text-[#141415]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Scrollable Chat Thread */}
          <div
            ref={chatScrollRef}
            className="relative z-10 my-2 flex-1 space-y-3.5 overflow-y-auto pr-1"
          >
            {activeTurns.length === 0 ? (
              <div className="space-y-3 pt-2">
                <div className="max-w-[92%] rounded-[20px] bg-white px-4 py-3.5 text-xs leading-relaxed text-[#27272A] shadow-[0_8px_20px_-6px_rgba(0,0,0,0.08)]">
                  Ask anything across{" "}
                  <strong className="font-semibold text-[#141415]">
                    {activeTeam?.name ?? "your team"}
                  </strong>{" "}
                  documents—including any documents adopted from the Innovation
                  Feed. Private docs stay locked by OpenFGA until the owner
                  approves access.
                </div>

                <div className="flex flex-wrap gap-2">
                  {STARTER_QUESTIONS.map((sample) => (
                    <button
                      key={sample}
                      type="button"
                      onClick={() => void runQuery(sample)}
                      className="rounded-full bg-white/90 px-3.5 py-1.5 text-left text-[11px] font-medium text-[#18181B] shadow-sm transition-all hover:bg-white hover:shadow"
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

                    {/* User Bubble */}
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

                    {/* Pipeline Progress */}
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

                    {/* AI Answer Bubble */}
                    <div className="max-w-[95%] rounded-[20px] bg-white px-4 py-3 shadow-[0_8px_20px_-6px_rgba(0,0,0,0.08)]">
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

                    {/* Mini Citation Cards */}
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

                    {/* Locked Private Documents */}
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
                                    <div className="truncate text-[11px] text-[#71717A]">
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
                                    value={reasons[key] ?? ""}
                                    onChange={(e) =>
                                      setReasons((prev) => ({
                                        ...prev,
                                        [key]: e.target.value,
                                      }))
                                    }
                                    placeholder="Optional reason..."
                                    className="h-8 flex-1 rounded-full bg-[#F3F3F4] px-3 text-xs"
                                    disabled={isSubmitting}
                                  />
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void handleRequestAccess(turn.id, doc)
                                    }
                                    disabled={isSubmitting}
                                    className="inline-flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-full bg-gradient-to-r from-[#F26B48] to-[#D94E2E] px-3.5 text-xs font-semibold text-white shadow-sm transition-all hover:brightness-105 disabled:opacity-50"
                                  >
                                    {isSubmitting
                                      ? "Requesting..."
                                      : "Request Access"}
                                  </button>
                                </div>
                              ) : doc.request_status === "PENDING" ? (
                                <p className="mt-2 text-[11px] text-[#C84326]">
                                  Waiting for {doc.owner_name} — auto re-runs on
                                  approval.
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

          {/* Floating White Pill Composer */}
          <form
            onSubmit={handleSubmit}
            className="relative z-10 flex items-center gap-2 rounded-full bg-white py-1.5 pl-4 pr-1.5 shadow-[0_10px_28px_-6px_rgba(0,0,0,0.14)]"
          >
            <Input
              value={queryInput}
              onChange={(e) => setQueryInput(e.target.value)}
              placeholder={
                activeTeam
                  ? `Ask ${activeTeam.name} documents anything...`
                  : "Select or create a team first..."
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
        </aside>
      </div>

      <CitationDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        citations={drawerCitations}
        selectedIndex={drawerIndex}
        onSelectIndex={setDrawerIndex}
      />
    </>
  );
}
