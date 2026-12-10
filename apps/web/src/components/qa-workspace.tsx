"use client";

import * as React from "react";
import {
  AlertTriangle,
  ArrowUpRight,
  BookOpen,
  CheckCircle2,
  Clock,
  KeyRound,
  Loader2,
  Lock,
  RefreshCw,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { WorkspaceShell } from "@/components/workspace-shell";
import { UploadDocumentModal } from "@/components/upload-document-modal";
import { CitationDrawer } from "@/components/citation-drawer";
import { MarkdownAnswer } from "@/components/markdown-answer";
import { Badge, type BadgeVariant } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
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
  { key: "grading", label: "CRAG Grading" },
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
  AMBIGUOUS: { variant: "warning", label: "CRAG: AMBIGUOUS (Rewritten)" },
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

export function QAWorkspace() {
  const { activeTeam, subscribeNotifications, pushToast } = useWorkspace();

  const [queryInput, setQueryInput] = React.useState("");
  const [turns, setTurns] = React.useState<QaTurn[]>([]);
  const [uploadOpen, setUploadOpen] = React.useState(false);

  // Citation drawer state
  const [drawerCitations, setDrawerCitations] = React.useState<CitationItem[]>(
    [],
  );
  const [drawerIndex, setDrawerIndex] = React.useState(0);
  const [drawerOpen, setDrawerOpen] = React.useState(false);

  // Per-locked-doc reason inputs & loading map
  const [reasons, setReasons] = React.useState<Record<string, string>>({});
  const [requestingMap, setRequestingMap] = React.useState<
    Record<string, boolean>
  >({});

  const abortRef = React.useRef<AbortController | null>(null);
  const turnsRef = React.useRef<QaTurn[]>([]);
  turnsRef.current = turns;

  const autoRerunHandledRef = React.useRef<Set<string>>(new Set());
  const bottomAnchorRef = React.useRef<HTMLDivElement | null>(null);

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

  // Auto Re-Run on Approval via GET /api/v1/notifications/stream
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
  const lastTurnLockedCount = lastActiveTurn?.lockedDocuments.length ?? 0;
  const lastTurnCitationCount = lastActiveTurn?.citations.length ?? 0;

  React.useEffect(() => {
    if (activeTurns.length > 0) {
      bottomAnchorRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [
    activeTurns.length,
    lastTurnStreaming,
    lastTurnLockedCount,
    lastTurnCitationCount,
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

  return (
    <WorkspaceShell onUploadClick={() => setUploadOpen(true)}>
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 pb-32">
        {/* Welcome Empty State */}
        {activeTurns.length === 0 ? (
          <Card className="overflow-hidden border-slate-200/90 bg-gradient-to-br from-white via-white to-indigo-50/40 shadow-sm">
            <CardContent className="p-6 sm:p-8">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="default">
                  <ShieldCheck className="h-3 w-3" />
                  Zero-Leakage PEP
                </Badge>
                <Badge variant="outline">Hybrid Qdrant + Neo4j GraphRAG</Badge>
                <Badge variant="outline">CRAG Self-Correction</Badge>
              </div>

              <h1 className="mt-5 text-2xl font-bold tracking-tight text-slate-900 sm:text-[26px]">
                Ask grounded questions across{" "}
                <span className="text-indigo-600">
                  {activeTeam?.name ?? "your team"}
                </span>
              </h1>
              <p className="mt-2.5 max-w-2xl text-sm leading-relaxed text-slate-600">
                Every answer is synthesized strictly from documents you are
                authorized to view in OpenFGA. If a relevant private document is
                discoverable, you&apos;ll see its safe title and owner to
                request access—and your answer re-runs automatically once
                approved.
              </p>

              <div className="mt-6">
                <div className="mb-2.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Try a starter question
                </div>
                <div className="flex flex-col gap-2.5">
                  {STARTER_QUESTIONS.map((sample) => (
                    <button
                      key={sample}
                      type="button"
                      onClick={() => void runQuery(sample)}
                      className="group flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 text-left text-xs font-medium text-slate-700 shadow-sm transition-all hover:border-indigo-300 hover:bg-indigo-50/30 hover:text-indigo-950"
                    >
                      <span className="leading-snug">{sample}</span>
                      <ArrowUpRight className="h-4 w-4 shrink-0 text-slate-400 transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-indigo-600" />
                    </button>
                  ))}
                </div>
              </div>
            </CardContent>
          </Card>
        ) : null}

        {/* Query Turns */}
        {activeTurns.map((turn) => {
          const cragInfo = turn.cragMeta
            ? CRAG_BADGE_MAP[turn.cragMeta.grade]
            : null;

          return (
            <div key={turn.id} className="space-y-4">
              {/* Auto-rerun indicator */}
              {turn.autoRerunForTitle ? (
                <div className="flex items-center gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-900">
                  <RefreshCw className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                  <span>
                    Access approved for &ldquo;{turn.autoRerunForTitle}&rdquo; —
                    automatically re-running your question with newly unlocked
                    context.
                  </span>
                </div>
              ) : null}

              {/* User Prompt Bubble */}
              <div className="flex justify-end">
                <div className="max-w-[85%] rounded-2xl rounded-tr-sm bg-indigo-600 px-4 py-3 text-sm font-medium leading-relaxed text-white shadow-sm sm:max-w-xl">
                  {turn.query}
                </div>
              </div>

              {/* Pipeline Progress Pill Bar */}
              <div className="rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 shadow-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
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
                        (!turn.isStreaming || turn.currentStage !== step.key);

                      return (
                        <span
                          key={step.key}
                          className={cn(
                            "inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors",
                            isActive
                              ? "bg-indigo-100 text-indigo-800 ring-1 ring-indigo-300"
                              : isDone
                                ? "bg-emerald-50 text-emerald-700"
                                : "bg-slate-100 text-slate-400",
                          )}
                        >
                          {isActive ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : isDone ? (
                            <CheckCircle2 className="h-3 w-3" />
                          ) : (
                            <Clock className="h-3 w-3" />
                          )}
                          {step.label}
                        </span>
                      );
                    })}
                  </div>
                  <span className="text-[11px] font-medium text-slate-500">
                    {turn.isStreaming
                      ? turn.statusMessage
                      : turn.cragMeta
                        ? `${turn.cragMeta.latency_ms}ms`
                        : "Completed"}
                  </span>
                </div>
              </div>

              {/* Grounded Answer Card */}
              <Card className="overflow-hidden border-slate-200 shadow-sm">
                <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/70 px-5 py-3">
                  <div className="flex items-center gap-2">
                    <Sparkles className="h-4 w-4 text-indigo-600" />
                    <CardTitle className="text-sm">Grounded Answer</CardTitle>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {cragInfo ? (
                      <Badge variant={cragInfo.variant}>{cragInfo.label}</Badge>
                    ) : null}
                    {turn.cragMeta?.trace_id ? (
                      <Badge
                        variant="outline"
                        className="font-mono text-[10px] text-slate-500"
                      >
                        trace:{turn.cragMeta.trace_id}
                      </Badge>
                    ) : null}
                  </div>
                </CardHeader>

                <CardContent className="space-y-4 px-5 pb-5 pt-4">
                  {turn.cragMeta?.rewritten_query ? (
                    <div className="rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2 text-xs text-amber-900">
                      <span className="font-semibold">CRAG Query Rewrite:</span>{" "}
                      {turn.cragMeta.rewritten_query}
                    </div>
                  ) : null}

                  {turn.errorMessage ? (
                    <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-3 text-xs text-rose-800">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                      <span>{turn.errorMessage}</span>
                    </div>
                  ) : null}

                  <div>
                    {turn.answer ? (
                      <MarkdownAnswer
                        text={turn.answer}
                        citations={turn.citations}
                        onOpenCitation={(idx) =>
                          openCitationDrawer(turn.citations, idx)
                        }
                      />
                    ) : turn.isStreaming ? (
                      <span className="inline-flex items-center gap-2 text-xs text-slate-500">
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-600" />
                        Retrieving and verifying grounded sources...
                      </span>
                    ) : (
                      <span className="text-xs italic text-slate-400">
                        No answer text generated.
                      </span>
                    )}
                  </div>

                  {/* Verified Sources & Compact Metadata Bar */}
                  {turn.citations.length > 0 || turn.cragMeta ? (
                    <div className="space-y-3 border-t border-slate-100 pt-3.5">
                      {turn.citations.length > 0 ? (
                        <div>
                          <div className="mb-2 flex items-center justify-between">
                            <button
                              type="button"
                              onClick={() =>
                                openCitationDrawer(turn.citations, 0)
                              }
                              className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-indigo-600 hover:text-indigo-700"
                            >
                              <BookOpen className="h-3.5 w-3.5" />
                              Verified Sources ({turn.citations.length})
                            </button>
                          </div>
                          <div className="flex flex-wrap gap-2">
                            {turn.citations.map((cit, idx) => (
                              <button
                                key={`${cit.chunk_id}-${idx}`}
                                type="button"
                                onClick={() =>
                                  openCitationDrawer(turn.citations, idx)
                                }
                                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-700 transition-colors hover:border-indigo-300 hover:bg-indigo-50/70"
                              >
                                <span className="inline-flex h-4 w-4 items-center justify-center rounded bg-indigo-600 text-[10px] font-bold text-white">
                                  {idx + 1}
                                </span>
                                <span className="max-w-[180px] truncate font-medium">
                                  {cit.title}
                                </span>
                                {cit.page_number !== undefined &&
                                cit.page_number !== null ? (
                                  <span className="text-[11px] text-slate-400">
                                    p.{cit.page_number}
                                  </span>
                                ) : null}
                              </button>
                            ))}
                          </div>
                        </div>
                      ) : null}

                      {turn.cragMeta ? (
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-500">
                          <span>
                            Latency:{" "}
                            <strong className="font-medium text-slate-700">
                              {turn.cragMeta.latency_ms}ms
                            </strong>
                          </span>
                          <span>
                            Allowed docs:{" "}
                            <strong className="font-medium text-slate-700">
                              {turn.cragMeta.allowed_doc_count}
                            </strong>
                          </span>
                          <span>
                            Retrieved:{" "}
                            <strong className="font-medium text-slate-700">
                              {turn.cragMeta.retrieved_chunk_count} chunks
                            </strong>
                          </span>
                          <span>
                            Reranked:{" "}
                            <strong className="font-medium text-slate-700">
                              top-{turn.cragMeta.reranked_chunk_count}
                            </strong>
                          </span>
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                </CardContent>
              </Card>

              {/* Refined Locked Private Documents Card */}
              {turn.lockedDocuments.length > 0 ? (
                <Card className="border-amber-200/90 bg-amber-50/45 shadow-sm">
                  <CardHeader className="pb-3">
                    <div className="flex items-start gap-3">
                      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-amber-100 text-amber-700">
                        <ShieldAlert className="h-4 w-4" />
                      </div>
                      <div>
                        <CardTitle className="text-sm text-amber-950">
                          Locked Private Documents (
                          {turn.lockedDocuments.length})
                        </CardTitle>
                        <p className="mt-0.5 text-xs text-amber-800/85">
                          Zero-leakage PEP blocked their content from the AI.
                          Only safe title &amp; owner metadata are shown.
                        </p>
                      </div>
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-3">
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
                          className="rounded-xl border border-amber-200/80 bg-white p-3.5 shadow-sm"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex min-w-0 items-center gap-2.5">
                              <Lock className="h-4 w-4 shrink-0 text-amber-600" />
                              <div className="min-w-0">
                                <div className="truncate text-sm font-semibold text-slate-900">
                                  {doc.title}
                                </div>
                                <div className="text-xs text-slate-500">
                                  Owner:{" "}
                                  <span className="font-medium text-slate-700">
                                    {doc.owner_name}
                                  </span>
                                </div>
                              </div>
                            </div>
                            <Badge variant={stateBadge.variant}>
                              {stateBadge.label}
                            </Badge>
                          </div>

                          {canRequest ? (
                            <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                              <Input
                                placeholder="Optional 1-line reason (e.g., Need details for lab project)"
                                value={reasons[key] ?? ""}
                                onChange={(e) =>
                                  setReasons((prev) => ({
                                    ...prev,
                                    [key]: e.target.value,
                                  }))
                                }
                                className="h-9 flex-1 text-xs"
                              />
                              <Button
                                size="sm"
                                disabled={isSubmitting}
                                onClick={() =>
                                  void handleRequestAccess(turn.id, doc)
                                }
                                className="h-9 shrink-0"
                              >
                                <KeyRound className="h-3.5 w-3.5" />
                                {isSubmitting
                                  ? "Requesting..."
                                  : "Request Access"}
                              </Button>
                            </div>
                          ) : doc.request_status === "PENDING" ? (
                            <div className="mt-3 flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2 text-xs text-amber-900">
                              <span className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-amber-500" />
                              <span>
                                Pending approval from{" "}
                                <strong>{doc.owner_name}</strong>. Your query
                                will auto re-run the moment they approve.
                              </span>
                            </div>
                          ) : null}
                        </div>
                      );
                    })}
                  </CardContent>
                </Card>
              ) : null}
            </div>
          );
        })}

        <div ref={bottomAnchorRef} />
      </div>

      {/* Sticky Floating Composer aligned to main column */}
      <div className="pointer-events-none fixed bottom-0 left-0 right-0 z-20 bg-gradient-to-t from-slate-50 via-slate-50/95 to-transparent px-4 pb-4 pt-6 sm:px-6 lg:left-[260px]">
        <form
          onSubmit={handleSubmit}
          className="pointer-events-auto mx-auto flex max-w-3xl items-center gap-2 rounded-2xl border border-slate-200 bg-white p-1.5 shadow-lg shadow-slate-900/5"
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
            className="h-10 flex-1 border-0 bg-transparent px-3 text-sm shadow-none focus-visible:ring-0"
          />
          <Button
            type="submit"
            size="default"
            disabled={!activeTeam || !queryInput.trim()}
            className="h-10 shrink-0 rounded-xl px-4 text-xs font-semibold"
          >
            <Send className="h-3.5 w-3.5" />
            <span>Ask</span>
          </Button>
        </form>
      </div>

      <UploadDocumentModal open={uploadOpen} onOpenChange={setUploadOpen} />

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
