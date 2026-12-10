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
          <Card className="bg-white shadow-[6px_6px_0px_0px_#000]">
            <CardContent className="p-6 sm:p-8">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="default">
                  <ShieldCheck className="h-3 w-3" />
                  Zero-Leakage PEP
                </Badge>
                <Badge variant="info">Hybrid Qdrant + Neo4j GraphRAG</Badge>
                <Badge variant="outline">CRAG Self-Correction</Badge>
              </div>

              <h1 className="mt-5 text-2xl font-black tracking-tight text-black sm:text-3xl">
                Ask grounded questions across{" "}
                <span className="bg-[#FFE500] px-1.5 py-0.5">
                  {activeTeam?.name ?? "your team"}
                </span>
              </h1>
              <p className="mt-3 max-w-2xl text-sm font-medium leading-relaxed text-neutral-700">
                Every answer is synthesized strictly from documents you are
                authorized to view in OpenFGA. If a relevant private document is
                discoverable, you&apos;ll see its safe title and owner to
                request access—and your answer re-runs automatically once
                approved.
              </p>

              <div className="mt-6">
                <div className="mb-2.5 font-mono text-[11px] font-bold uppercase tracking-wider text-black">
                  Try a starter question
                </div>
                <div className="flex flex-col gap-2.5">
                  {STARTER_QUESTIONS.map((sample) => (
                    <button
                      key={sample}
                      type="button"
                      onClick={() => void runQuery(sample)}
                      className="group flex items-center justify-between gap-3 border-2 border-black bg-white px-4 py-3 text-left text-xs font-bold text-black shadow-[3px_3px_0px_0px_#000] transition-all hover:-translate-x-[1px] hover:-translate-y-[1px] hover:bg-[#FFE500] hover:shadow-[4px_4px_0px_0px_#000] active:translate-x-[2px] active:translate-y-[2px] active:shadow-none"
                    >
                      <span className="leading-snug">{sample}</span>
                      <ArrowUpRight className="h-4 w-4 shrink-0 text-black" />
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
              {turn.autoRerunForTitle ? (
                <div className="flex items-center gap-2.5 border-2 border-black bg-[#7DF9AA] px-4 py-2.5 text-xs font-bold text-black shadow-[3px_3px_0px_0px_#000]">
                  <RefreshCw className="h-3.5 w-3.5 shrink-0" />
                  <span>
                    Access approved for &ldquo;{turn.autoRerunForTitle}&rdquo; —
                    automatically re-running your question with newly unlocked
                    context.
                  </span>
                </div>
              ) : null}

              {/* User Prompt Bubble */}
              <div className="flex justify-end">
                <div className="max-w-[85%] border-2 border-black bg-[#FFE500] px-4 py-3 text-sm font-bold leading-relaxed text-black shadow-[4px_4px_0px_0px_#000] sm:max-w-xl">
                  {turn.query}
                </div>
              </div>

              {/* Pipeline Progress Pill Bar */}
              <div className="border-2 border-black bg-white px-3.5 py-2.5 shadow-[3px_3px_0px_0px_#000]">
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
                            "inline-flex items-center gap-1 border-2 border-black px-2 py-0.5 font-mono text-[10px] font-bold uppercase transition-colors",
                            isActive
                              ? "bg-[#FFE500] text-black shadow-[2px_2px_0px_0px_#000]"
                              : isDone
                                ? "bg-[#7DF9AA] text-black"
                                : "bg-[#F4F1EA] text-neutral-600",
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
                  <span className="font-mono text-[10px] font-bold uppercase text-neutral-700">
                    {turn.isStreaming
                      ? turn.statusMessage
                      : turn.cragMeta
                        ? `${turn.cragMeta.latency_ms}ms`
                        : "Completed"}
                  </span>
                </div>
              </div>

              {/* Grounded Answer Card */}
              <Card className="overflow-hidden">
                <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 border-b-2 border-black bg-[#FFFDF7] px-5 py-3">
                  <div className="flex items-center gap-2">
                    <span className="border-2 border-black bg-[#70E1FF] p-1">
                      <Sparkles className="h-3.5 w-3.5 text-black" />
                    </span>
                    <CardTitle className="text-sm font-black uppercase tracking-tight">
                      Grounded Answer
                    </CardTitle>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {cragInfo ? (
                      <Badge variant={cragInfo.variant}>{cragInfo.label}</Badge>
                    ) : null}
                    {turn.cragMeta?.trace_id ? (
                      <Badge
                        variant="outline"
                        className="font-mono text-[10px] text-black"
                      >
                        trace:{turn.cragMeta.trace_id}
                      </Badge>
                    ) : null}
                  </div>
                </CardHeader>

                <CardContent className="space-y-4 px-5 pb-5 pt-4">
                  {turn.cragMeta?.rewritten_query ? (
                    <div className="border-2 border-black bg-[#FFF3CC] px-3.5 py-2 text-xs font-medium text-black">
                      <span className="font-mono font-bold uppercase">
                        CRAG Rewrite:
                      </span>{" "}
                      {turn.cragMeta.rewritten_query}
                    </div>
                  ) : null}

                  {turn.errorMessage ? (
                    <div className="flex items-start gap-2 border-2 border-black bg-[#FF6B6B] px-3.5 py-3 text-xs font-bold text-black">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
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
                      <span className="inline-flex items-center gap-2 font-mono text-xs font-bold uppercase text-neutral-700">
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-black" />
                        Retrieving and verifying grounded sources...
                      </span>
                    ) : (
                      <span className="text-xs font-medium italic text-neutral-600">
                        No answer text generated.
                      </span>
                    )}
                  </div>

                  {/* Verified Sources & Compact Metadata Bar */}
                  {turn.citations.length > 0 || turn.cragMeta ? (
                    <div className="space-y-3 border-t-2 border-black pt-3.5">
                      {turn.citations.length > 0 ? (
                        <div>
                          <div className="mb-2 flex items-center justify-between">
                            <button
                              type="button"
                              onClick={() =>
                                openCitationDrawer(turn.citations, 0)
                              }
                              className="inline-flex items-center gap-1.5 font-mono text-[11px] font-bold uppercase tracking-wider text-black underline decoration-2 hover:bg-[#70E1FF]"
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
                                className="inline-flex items-center gap-1.5 border-2 border-black bg-white px-2.5 py-1.5 text-xs font-bold text-black shadow-[2px_2px_0px_0px_#000] transition-all hover:-translate-x-[1px] hover:-translate-y-[1px] hover:bg-[#70E1FF] hover:shadow-[3px_3px_0px_0px_#000]"
                              >
                                <span className="inline-flex h-4 w-4 items-center justify-center border border-black bg-[#FFE500] font-mono text-[10px] font-black text-black">
                                  {idx + 1}
                                </span>
                                <span className="max-w-[180px] truncate">
                                  {cit.title}
                                </span>
                                {cit.page_number !== undefined &&
                                cit.page_number !== null ? (
                                  <span className="font-mono text-[10px] text-neutral-700">
                                    p.{cit.page_number}
                                  </span>
                                ) : null}
                              </button>
                            ))}
                          </div>
                        </div>
                      ) : null}

                      {turn.cragMeta ? (
                        <div className="flex flex-wrap items-center gap-2 font-mono text-[10px] font-bold uppercase text-black">
                          <span className="border border-black bg-[#F4F1EA] px-2 py-0.5">
                            Latency: {turn.cragMeta.latency_ms}ms
                          </span>
                          <span className="border border-black bg-[#F4F1EA] px-2 py-0.5">
                            Allowed docs: {turn.cragMeta.allowed_doc_count}
                          </span>
                          <span className="border border-black bg-[#F4F1EA] px-2 py-0.5">
                            Retrieved: {turn.cragMeta.retrieved_chunk_count}
                          </span>
                          <span className="border border-black bg-[#F4F1EA] px-2 py-0.5">
                            Reranked: top-{turn.cragMeta.reranked_chunk_count}
                          </span>
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                </CardContent>
              </Card>

              {/* Refined Locked Private Documents Card */}
              {turn.lockedDocuments.length > 0 ? (
                <Card className="bg-[#FFF3CC] shadow-[4px_4px_0px_0px_#000]">
                  <CardHeader className="pb-3">
                    <div className="flex items-start gap-3">
                      <div className="flex h-8 w-8 shrink-0 items-center justify-center border-2 border-black bg-[#FFBE3B] text-black shadow-[2px_2px_0px_0px_#000]">
                        <ShieldAlert className="h-4 w-4" />
                      </div>
                      <div>
                        <CardTitle className="text-sm font-black uppercase tracking-tight text-black">
                          Locked Private Documents (
                          {turn.lockedDocuments.length})
                        </CardTitle>
                        <p className="mt-0.5 text-xs font-medium text-neutral-900">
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
                          className="border-2 border-black bg-white p-3.5 shadow-[3px_3px_0px_0px_#000]"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex min-w-0 items-center gap-2.5">
                              <Lock className="h-4 w-4 shrink-0 text-black" />
                              <div className="min-w-0">
                                <div className="truncate text-sm font-black text-black">
                                  {doc.title}
                                </div>
                                <div className="text-xs font-medium text-neutral-700">
                                  Owner:{" "}
                                  <span className="font-bold text-black">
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
                            <div className="mt-3 flex items-center gap-2 border-2 border-black bg-[#FFBE3B] px-3 py-2 text-xs font-bold text-black">
                              <span className="h-2.5 w-2.5 shrink-0 animate-pulse border border-black bg-white" />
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
      <div className="pointer-events-none fixed bottom-0 left-0 right-0 z-20 px-4 pb-4 pt-3 sm:px-6 lg:left-[260px]">
        <form
          onSubmit={handleSubmit}
          className="pointer-events-auto mx-auto flex max-w-3xl items-center gap-2 border-2 border-black bg-white p-1.5 shadow-[5px_5px_0px_0px_#000]"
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
            className="h-10 flex-1 border-0 bg-transparent px-3 text-sm font-medium focus-visible:bg-transparent focus-visible:shadow-none"
          />
          <Button
            type="submit"
            size="default"
            disabled={!activeTeam || !queryInput.trim()}
            className="h-10 shrink-0 px-4"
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
