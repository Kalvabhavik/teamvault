"use client";

import * as React from "react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  History,
  Loader2,
  Lock,
  MessageSquare,
  Mic,
  MicOff,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  ShieldAlert,
  Sparkles,
  Square,
  Trash2,
  X,
} from "lucide-react";
import { CitationDrawer } from "@/components/citation-drawer";
import { MarkdownAnswer } from "@/components/markdown-answer";
import { Badge, type BadgeVariant } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { WorkspaceShell } from "@/components/workspace-shell";
import { useWorkspace } from "@/contexts/workspace-context";
import {
  accessRequestsApi,
  ApiClientError,
  conversationsApi,
  streamQaQuery,
} from "@/lib/api";
import { cn, formatRelativeTime } from "@/lib/utils";
import type {
  ChatHistoryTurn,
  CitationItem,
  ConversationMessageOut,
  ConversationOut,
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

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionInstance {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionInstance;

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

const STARTER_PROMPTS = [
  {
    title: "Course & Project Grading",
    prompt: "What is the CS-301 grading breakdown?",
  },
  {
    title: "Test Zero-Leakage Private Doc",
    prompt: "What is the waiver code in Prof. Rao's private grading rubric?",
  },
  {
    title: "Cross-Team Vector Caching",
    prompt: "What reduced p95 RAG query latency from 920ms to 185ms?",
  },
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

function messagesToTurns(
  msgs: ConversationMessageOut[],
  teamId: string,
): ChatTurn[] {
  const turns: ChatTurn[] = [];
  let pendingUserMsg: ConversationMessageOut | null = null;

  for (const m of msgs) {
    if (m.role === "user") {
      if (pendingUserMsg) {
        turns.push({
          id: pendingUserMsg.id,
          teamId,
          query: pendingUserMsg.content,
          answer: "",
          isStreaming: false,
          currentStage: null,
          visitedStages: [],
          statusMessage: "Stopped",
          citations: [],
          lockedDocuments: [],
          cragMeta: null,
          errorMessage: null,
          finishedAt: pendingUserMsg.created_at,
        });
      }
      pendingUserMsg = m;
    } else if (m.role === "assistant") {
      turns.push({
        id: m.id,
        teamId,
        query: pendingUserMsg?.content ?? "",
        answer: m.content,
        isStreaming: false,
        currentStage: null,
        visitedStages: [],
        statusMessage: "Done",
        citations: m.citations ?? [],
        lockedDocuments: m.locked_documents ?? [],
        cragMeta: m.crag_meta ?? null,
        errorMessage: null,
        finishedAt: m.created_at,
      });
      pendingUserMsg = null;
    }
  }

  if (pendingUserMsg) {
    turns.push({
      id: pendingUserMsg.id,
      teamId,
      query: pendingUserMsg.content,
      answer: "",
      isStreaming: false,
      currentStage: null,
      visitedStages: [],
      statusMessage: "Done",
      citations: [],
      lockedDocuments: [],
      cragMeta: null,
      errorMessage: null,
      finishedAt: pendingUserMsg.created_at,
    });
  }

  return turns;
}

export function ChatPageWorkspace() {
  const { activeTeam, subscribeNotifications, pushToast } = useWorkspace();

  const [conversations, setConversations] = React.useState<ConversationOut[]>(
    [],
  );
  const [activeConvId, setActiveConvId] = React.useState<string | null>(null);
  const [historySearch, setHistorySearch] = React.useState("");
  const [loadingHistory, setLoadingHistory] = React.useState(true);
  const [mobileHistoryOpen, setMobileHistoryOpen] = React.useState(false);

  const [renamingId, setRenamingId] = React.useState<string | null>(null);
  const [renameText, setRenameText] = React.useState("");

  const [turns, setTurns] = React.useState<ChatTurn[]>([]);
  const [queryInput, setQueryInput] = React.useState("");
  const [editingTurnId, setEditingTurnId] = React.useState<string | null>(null);
  const [editPromptText, setEditPromptText] = React.useState("");
  const [copiedTurnId, setCopiedTurnId] = React.useState<string | null>(null);

  const [reasons, setReasons] = React.useState<Record<string, string>>({});
  const [requestingMap, setRequestingMap] = React.useState<
    Record<string, boolean>
  >({});

  const [drawerOpen, setDrawerOpen] = React.useState(false);
  const [drawerCitations, setDrawerCitations] = React.useState<CitationItem[]>(
    [],
  );
  const [drawerIndex, setDrawerIndex] = React.useState(0);

  // Voice mic state (Web Speech API)
  const [isListening, setIsListening] = React.useState(false);
  const recognitionRef = React.useRef<SpeechRecognitionInstance | null>(null);

  const chatScrollRef = React.useRef<HTMLDivElement>(null);
  const composerRef = React.useRef<HTMLTextAreaElement>(null);
  const abortRef = React.useRef<AbortController | null>(null);
  const turnsRef = React.useRef<ChatTurn[]>([]);
  const activeConvIdRef = React.useRef<string | null>(null);
  const autoRerunHandledRef = React.useRef<Set<string>>(new Set());
  const promptHandledRef = React.useRef(false);

  React.useEffect(() => {
    turnsRef.current = turns;
  }, [turns]);

  React.useEffect(() => {
    activeConvIdRef.current = activeConvId;
  }, [activeConvId]);

  const loadConversations = React.useCallback(async () => {
    if (!activeTeam) {
      setConversations([]);
      setActiveConvId(null);
      setTurns([]);
      setLoadingHistory(false);
      return;
    }
    setLoadingHistory(true);
    try {
      const res = await conversationsApi.list(activeTeam.id);
      setConversations(res.conversations);
      if (res.conversations.length > 0 && !activeConvIdRef.current) {
        const firstId = res.conversations[0].id;
        setActiveConvId(firstId);
        const detail = await conversationsApi.get(firstId);
        setTurns(messagesToTurns(detail.messages, activeTeam.id));
      } else if (res.conversations.length === 0) {
        setActiveConvId(null);
        setTurns([]);
      }
    } catch {
      // keep clean UI
    } finally {
      setLoadingHistory(false);
    }
  }, [activeTeam]);

  React.useEffect(() => {
    setActiveConvId(null);
    setTurns([]);
    void loadConversations();
  }, [activeTeam?.id, loadConversations]);

  const selectConversation = async (convId: string) => {
    if (!activeTeam) return;
    abortRef.current?.abort();
    setActiveConvId(convId);
    setMobileHistoryOpen(false);
    try {
      const detail = await conversationsApi.get(convId);
      setTurns(messagesToTurns(detail.messages, activeTeam.id));
    } catch {
      pushToast({
        title: "Could not load conversation",
        tone: "error",
      });
    }
  };

  const handleNewChat = () => {
    abortRef.current?.abort();
    setActiveConvId(null);
    setTurns([]);
    setMobileHistoryOpen(false);
    composerRef.current?.focus();
  };

  const updateTurn = React.useCallback(
    (turnId: string, updater: (prev: ChatTurn) => ChatTurn) => {
      setTurns((prev) => prev.map((t) => (t.id === turnId ? updater(t) : t)));
    },
    [],
  );

  const runQuery = React.useCallback(
    async (
      rawQuery: string,
      opts?: { autoRerunForTitle?: string; forceNewChat?: boolean },
    ) => {
      const query = rawQuery.trim();
      if (!query || !activeTeam) return;

      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      // Ensure persisted conversation exists
      let targetConvId = opts?.forceNewChat ? null : activeConvIdRef.current;
      if (!targetConvId) {
        const autoTitle =
          query.length > 46 ? `${query.slice(0, 46).trim()}...` : query;
        try {
          const created = await conversationsApi.create({
            team_id: activeTeam.id,
            title: autoTitle,
          });
          targetConvId = created.id;
          setActiveConvId(created.id);
          activeConvIdRef.current = created.id;
          setConversations((prev) => [created, ...prev]);
        } catch {
          // Proceed even if persistence unavailable
        }
      }

      // Build multi-turn history from previous turns in current conversation
      const historyPayload: ChatHistoryTurn[] = [];
      if (!opts?.forceNewChat) {
        for (const t of turnsRef.current.slice(-5)) {
          if (t.query) historyPayload.push({ role: "user", content: t.query });
          if (t.answer)
            historyPayload.push({ role: "assistant", content: t.answer });
        }
      }

      if (targetConvId) {
        void conversationsApi
          .appendMessage(targetConvId, { role: "user", content: query })
          .catch(() => {});
      }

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
      setTurns((prev) => (opts?.forceNewChat ? [initialTurn] : [...prev, initialTurn]));

      let finalAnswer = "";
      let finalCitations: CitationItem[] = [];
      let finalLocked: LockedDocumentItem[] = [];
      let finalCrag: QACragMetaEvent | null = null;

      try {
        await streamQaQuery(
          {
            team_id: activeTeam.id,
            query,
            top_k: 6,
            conversation_id: targetConvId,
            history: historyPayload,
          },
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
              finalAnswer += evt.text;
              updateTurn(turnId, (t) => ({
                ...t,
                answer: t.answer + evt.text,
              }));
            },
            onCitations: (evt) => {
              finalCitations = evt.citations;
              updateTurn(turnId, (t) => ({
                ...t,
                citations: evt.citations,
              }));
            },
            onLockedDocuments: (evt) => {
              finalLocked = evt.locked_documents;
              updateTurn(turnId, (t) => ({
                ...t,
                lockedDocuments: evt.locked_documents,
              }));
            },
            onCragMeta: (evt) => {
              finalCrag = evt;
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

        if (targetConvId && (finalAnswer || finalLocked.length > 0)) {
          void conversationsApi
            .appendMessage(targetConvId, {
              role: "assistant",
              content: finalAnswer || "Restricted documents matched your query.",
              citations: finalCitations,
              locked_documents: finalLocked,
              crag_meta: finalCrag,
            })
            .catch(() => {});
        }
      } catch (err) {
        if ((err as Error)?.name === "AbortError") {
          updateTurn(turnId, (t) => ({ ...t, isStreaming: false }));
          if (targetConvId && finalAnswer) {
            void conversationsApi
              .appendMessage(targetConvId, {
                role: "assistant",
                content: finalAnswer,
                citations: finalCitations,
                locked_documents: finalLocked,
                crag_meta: finalCrag,
              })
              .catch(() => {});
          }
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

  // Support deep-link `/chat?prompt=...` from Innovation Feed "Ask AI"
  React.useEffect(() => {
    if (promptHandledRef.current || !activeTeam || typeof window === "undefined") {
      return;
    }
    const q = new URLSearchParams(window.location.search).get("prompt");
    if (q && q.trim()) {
      promptHandledRef.current = true;
      window.history.replaceState({}, "", "/chat");
      void runQuery(q.trim(), { forceNewChat: true });
    }
  }, [activeTeam, runQuery]);

  // Auto re-run when owner approves a locked document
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
  const lastTurn = activeTurns[activeTurns.length - 1];
  const isAnyStreaming = lastTurn?.isStreaming ?? false;

  React.useEffect(() => {
    if (chatScrollRef.current) {
      chatScrollRef.current.scrollTop = chatScrollRef.current.scrollHeight;
    }
  }, [
    activeTurns.length,
    isAnyStreaming,
    lastTurn?.lockedDocuments.length,
    lastTurn?.citations.length,
    lastTurn?.answer.length,
  ]);

  const handleStopGenerating = () => {
    abortRef.current?.abort();
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (isAnyStreaming || !queryInput.trim()) return;
    const text = queryInput;
    setQueryInput("");
    void runQuery(text);
  };

  const handleComposerKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      if (!isAnyStreaming && queryInput.trim()) {
        const text = queryInput;
        setQueryInput("");
        void runQuery(text);
      }
    }
  };

  const toggleMicrophone = () => {
    if (isListening) {
      recognitionRef.current?.stop();
      setIsListening(false);
      return;
    }
    const win = window as unknown as {
      SpeechRecognition?: SpeechRecognitionCtor;
      webkitSpeechRecognition?: SpeechRecognitionCtor;
    };
    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SpeechRec) {
      pushToast({
        title: "Voice input unavailable in this browser",
        description: "Web Speech API works in Chrome/Edge/Safari.",
        tone: "warning",
      });
      return;
    }

    try {
      const rec = new SpeechRec();
      rec.continuous = false;
      rec.interimResults = true;
      rec.lang = "en-US";

      const baseText = queryInput.trim();
      rec.onresult = (event) => {
        let spoken = "";
        for (let i = 0; i < event.results.length; i += 1) {
          spoken += event.results[i][0].transcript;
        }
        setQueryInput(baseText ? `${baseText} ${spoken}` : spoken);
      };
      rec.onerror = () => {
        setIsListening(false);
        pushToast({
          title: "Microphone error",
          description: "Allow microphone access in your browser to dictate.",
          tone: "warning",
        });
      };
      rec.onend = () => {
        setIsListening(false);
      };
      recognitionRef.current = rec;
      setIsListening(true);
      rec.start();
    } catch {
      setIsListening(false);
    }
  };

  const handleCopyAnswer = async (turnId: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedTurnId(turnId);
      window.setTimeout(() => setCopiedTurnId(null), 1800);
    } catch {
      // Clipboard unavailable
    }
  };

  const handleRenameSubmit = async (convId: string) => {
    const trimmed = renameText.trim();
    if (!trimmed) {
      setRenamingId(null);
      return;
    }
    try {
      const updated = await conversationsApi.rename(convId, { title: trimmed });
      setConversations((prev) =>
        prev.map((c) => (c.id === convId ? updated : c)),
      );
    } catch {
      pushToast({ title: "Rename failed", tone: "error" });
    } finally {
      setRenamingId(null);
    }
  };

  const handleDeleteConversation = async (convId: string) => {
    try {
      await conversationsApi.remove(convId);
      const remaining = conversations.filter((c) => c.id !== convId);
      setConversations(remaining);
      if (activeConvId === convId) {
        if (remaining.length > 0 && activeTeam) {
          void selectConversation(remaining[0].id);
        } else {
          setActiveConvId(null);
          setTurns([]);
        }
      }
      pushToast({ title: "Conversation deleted", tone: "info" });
    } catch {
      pushToast({ title: "Delete failed", tone: "error" });
    }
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
          err instanceof ApiClientError ? err.message : "Try again shortly.",
        tone: "error",
      });
    } finally {
      setRequestingMap((prev) => ({ ...prev, [key]: false }));
    }
  };

  const filteredConversations = React.useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    if (!q) return conversations;
    return conversations.filter((c) => c.title.toLowerCase().includes(q));
  }, [conversations, historySearch]);

  const activeConvTitle =
    conversations.find((c) => c.id === activeConvId)?.title ?? "New Chat";

  const historySidebarContent = (
    <div className="flex h-full flex-col gap-3">
      <Button
        type="button"
        onClick={handleNewChat}
        className="w-full justify-center"
      >
        <Plus className="h-4 w-4" />
        New Chat
      </Button>

      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#71717A]" />
        <Input
          value={historySearch}
          onChange={(e) => setHistorySearch(e.target.value)}
          placeholder="Search chat history..."
          className="h-9 rounded-full border-0 bg-white pl-8 text-xs shadow-sm"
        />
      </div>

      <div className="flex-1 space-y-1.5 overflow-y-auto pr-1">
        {loadingHistory ? (
          <div className="flex items-center justify-center py-8 text-xs text-[#71717A]">
            <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin text-[#E85D3F]" />
            Loading chats...
          </div>
        ) : filteredConversations.length === 0 ? (
          <div className="rounded-2xl bg-white/80 p-4 text-center text-xs text-[#71717A]">
            No conversations yet. Ask a question to start one!
          </div>
        ) : (
          filteredConversations.map((conv) => {
            const isSelected = activeConvId === conv.id;
            const isRenaming = renamingId === conv.id;
            return (
              <div
                key={conv.id}
                className={cn(
                  "group flex items-center justify-between gap-1.5 rounded-2xl px-3 py-2 text-xs transition-all",
                  isSelected
                    ? "bg-white font-semibold text-[#141415] shadow-sm"
                    : "text-[#3F3F46] hover:bg-white/70",
                )}
              >
                {isRenaming ? (
                  <input
                    autoFocus
                    value={renameText}
                    onChange={(e) => setRenameText(e.target.value)}
                    onBlur={() => void handleRenameSubmit(conv.id)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") void handleRenameSubmit(conv.id);
                      if (e.key === "Escape") setRenamingId(null);
                    }}
                    className="w-full rounded-lg bg-[#F3F3F4] px-2 py-1 text-xs focus:outline-none"
                  />
                ) : (
                  <button
                    type="button"
                    onClick={() => void selectConversation(conv.id)}
                    className="flex min-w-0 flex-1 items-center gap-2 text-left"
                  >
                    <MessageSquare
                      className={cn(
                        "h-3.5 w-3.5 shrink-0",
                        isSelected ? "text-[#E85D3F]" : "text-[#71717A]",
                      )}
                    />
                    <div className="min-w-0">
                      <div className="truncate">{conv.title}</div>
                      <div className="text-[10px] font-normal text-[#71717A]">
                        {formatRelativeTime(conv.updated_at)}
                      </div>
                    </div>
                  </button>
                )}

                {!isRenaming ? (
                  <div className="flex shrink-0 items-center gap-0.5 opacity-80 sm:opacity-0 sm:group-hover:opacity-100">
                    <button
                      type="button"
                      onClick={() => {
                        setRenamingId(conv.id);
                        setRenameText(conv.title);
                      }}
                      aria-label={`Rename ${conv.title}`}
                      className="rounded-full p-1 text-[#71717A] hover:bg-[#F3F3F4] hover:text-[#141415]"
                    >
                      <Pencil className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteConversation(conv.id)}
                      aria-label={`Delete ${conv.title}`}
                      className="rounded-full p-1 text-[#71717A] hover:bg-rose-500/12 hover:text-rose-700"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                ) : null}
              </div>
            );
          })
        )}
      </div>
    </div>
  );

  return (
    <WorkspaceShell>
      <div className="flex flex-1 gap-4 overflow-hidden lg:h-[calc(100vh-5.5rem)]">
        {/* Left Conversation History Panel (Desktop) */}
        <aside className="hidden w-[270px] shrink-0 flex-col rounded-[24px] bg-[#E8E8EB]/90 p-3.5 lg:flex xl:w-[290px]">
          {historySidebarContent}
        </aside>

        {/* Mobile History Drawer */}
        {mobileHistoryOpen ? (
          <div className="fixed inset-0 z-[60] flex p-3 lg:hidden">
            <div
              className="fixed inset-0 bg-black/40 backdrop-blur-sm"
              onClick={() => setMobileHistoryOpen(false)}
            />
            <aside className="relative z-10 flex h-full w-[290px] max-w-[85vw] flex-col rounded-[24px] bg-[#F3F3F4] p-4 shadow-2xl">
              <div className="mb-3 flex items-center justify-between">
                <span className="text-sm font-semibold text-[#141415]">
                  Chat History
                </span>
                <button
                  type="button"
                  onClick={() => setMobileHistoryOpen(false)}
                  aria-label="Close chat history"
                  className="rounded-full bg-white p-1.5 text-[#52525B] shadow-sm"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              {historySidebarContent}
            </aside>
          </div>
        ) : null}

        {/* Right ChatGPT-Style Workspace */}
        <section className="relative flex min-w-0 flex-1 flex-col justify-between overflow-hidden rounded-[26px] bg-gradient-to-b from-[#DFD7D4] via-[#EAEAEB] to-[#DEDEE1] p-4 shadow-[0_12px_30px_-10px_rgba(0,0,0,0.08)] sm:p-5">
          {/* Top Coral Glow */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-12 left-1/2 h-40 w-80 -translate-x-1/2 rounded-full bg-[#E85D3F]/22 blur-2xl"
          />

          {/* Chat Header Bar */}
          <header className="relative z-10 flex flex-wrap items-center justify-between gap-2 border-b border-black/[0.06] pb-3">
            <div className="flex min-w-0 items-center gap-2">
              <button
                type="button"
                onClick={() => setMobileHistoryOpen(true)}
                className="inline-flex h-8 items-center gap-1.5 rounded-full bg-white px-3 text-xs font-semibold text-[#141415] shadow-sm lg:hidden"
              >
                <History className="h-3.5 w-3.5 text-[#E85D3F]" />
                <span>History</span>
              </button>

              <div className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-[#F06846] to-[#DF5230] px-3.5 py-1 text-xs font-semibold text-white shadow-sm">
                <Sparkles className="h-3.5 w-3.5" />
                <span>AI Chatbot</span>
              </div>
              <h1 className="truncate text-sm font-semibold text-[#141415]">
                {activeConvTitle}
              </h1>
            </div>

            <div className="flex items-center gap-2">
              {activeTeam ? (
                <span className="hidden rounded-full bg-white/85 px-3 py-1 text-[11px] font-medium text-[#52525B] shadow-sm sm:inline-block">
                  {activeTeam.name} · CRAG + GraphRAG
                </span>
              ) : null}
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={handleNewChat}
                className="lg:hidden"
              >
                <Plus className="h-3.5 w-3.5" />
                New
              </Button>
            </div>
          </header>

          {/* Scrollable Messages */}
          <div
            ref={chatScrollRef}
            className="relative z-10 my-3 flex-1 space-y-4 overflow-y-auto px-1 pr-2"
          >
            {activeTurns.length === 0 ? (
              <div className="mx-auto flex max-w-2xl flex-col items-center justify-center py-10 text-center">
                <div className="flex h-12 w-12 items-center justify-center rounded-full bg-gradient-to-br from-[#F26B48] to-[#D94E2E] text-white shadow-[0_10px_24px_-4px_rgba(232,93,63,0.5)]">
                  <Sparkles className="h-5 w-5" />
                </div>
                <h2 className="mt-4 text-xl font-semibold tracking-tight text-[#141415]">
                  What can I help your team research?
                </h2>
                <p className="mt-1.5 max-w-md text-xs leading-relaxed text-[#52525B]">
                  Ask multi-turn questions across{" "}
                  <strong>{activeTeam?.name ?? "your team"}</strong> documents
                  and adopted Innovation Feed papers, or dictate with the voice
                  microphone.
                </p>

                <div className="mt-6 grid w-full grid-cols-1 gap-2.5 sm:grid-cols-3">
                  {STARTER_PROMPTS.map((item) => (
                    <button
                      key={item.title}
                      type="button"
                      onClick={() => void runQuery(item.prompt)}
                      className="rounded-[20px] bg-white/90 p-3.5 text-left shadow-sm transition-all hover:-translate-y-0.5 hover:bg-white hover:shadow-md"
                    >
                      <div className="text-xs font-semibold text-[#141415]">
                        {item.title}
                      </div>
                      <div className="mt-1 line-clamp-2 text-[11px] text-[#71717A]">
                        {item.prompt}
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="mx-auto max-w-3xl space-y-5">
                {activeTurns.map((turn) => {
                  const cragInfo = turn.cragMeta
                    ? CRAG_BADGE_MAP[turn.cragMeta.grade]
                    : null;
                  const isEditingThis = editingTurnId === turn.id;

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

                      {/* User Message + Edit Prompt */}
                      {turn.query ? (
                        <div className="group flex flex-col items-end">
                          {isEditingThis ? (
                            <div className="w-full max-w-[85%] space-y-2 rounded-[20px] bg-white p-3 shadow-sm">
                              <Input
                                value={editPromptText}
                                onChange={(e) =>
                                  setEditPromptText(e.target.value)
                                }
                                className="h-9 text-xs"
                              />
                              <div className="flex justify-end gap-1.5">
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  onClick={() => setEditingTurnId(null)}
                                >
                                  Cancel
                                </Button>
                                <Button
                                  size="sm"
                                  onClick={() => {
                                    const nextQ = editPromptText.trim();
                                    setEditingTurnId(null);
                                    if (nextQ) void runQuery(nextQ);
                                  }}
                                >
                                  Send Edited
                                </Button>
                              </div>
                            </div>
                          ) : (
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingTurnId(turn.id);
                                  setEditPromptText(turn.query);
                                }}
                                aria-label="Edit prompt"
                                className="rounded-full bg-white/75 p-1.5 text-[#71717A] opacity-80 shadow-sm transition hover:bg-white hover:text-[#141415] sm:opacity-0 sm:group-hover:opacity-100"
                              >
                                <Pencil className="h-3 w-3" />
                              </button>
                              <div className="max-w-[85%] rounded-[18px] bg-[#CECED2]/90 px-4 py-2.5 text-xs font-medium leading-relaxed text-[#18181B] sm:text-sm">
                                {turn.query}
                              </div>
                            </div>
                          )}
                          <span className="mt-1 px-1 text-[10px] text-[#71717A]">
                            {turn.isStreaming
                              ? turn.statusMessage
                              : turn.cragMeta
                                ? `${turn.cragMeta.latency_ms}ms · ${turn.cragMeta.allowed_doc_count} docs`
                                : "Sent"}
                          </span>
                        </div>
                      ) : null}

                      {/* Streaming Pipeline Progress */}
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
                              turn.isStreaming &&
                              turn.currentStage === step.key;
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

                      {/* Assistant Answer Card */}
                      <div className="rounded-[22px] bg-white px-4 py-3.5 shadow-[0_8px_20px_-6px_rgba(0,0,0,0.08)] sm:px-5">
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
                            onOpenCitation={(idx) => {
                              setDrawerCitations(turn.citations);
                              setDrawerIndex(idx);
                              setDrawerOpen(true);
                            }}
                          />
                        ) : turn.isStreaming ? (
                          <span className="inline-flex items-center gap-2 text-xs text-[#71717A]">
                            <Loader2 className="h-3.5 w-3.5 animate-spin text-[#E85D3F]" />
                            Retrieving and verifying grounded sources...
                          </span>
                        ) : (
                          <span className="text-xs italic text-[#71717A]">
                            Generation stopped.
                          </span>
                        )}

                        {!turn.isStreaming && (turn.answer || turn.query) ? (
                          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-black/[0.06] pt-2.5">
                            <div className="flex flex-wrap items-center gap-1.5">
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

                            <div className="flex items-center gap-1.5">
                              {turn.answer ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    void handleCopyAnswer(turn.id, turn.answer)
                                  }
                                  className="inline-flex items-center gap-1 rounded-full bg-[#F3F3F4] px-2.5 py-1 text-[11px] font-medium text-[#3F3F46] hover:bg-[#E7E7EA]"
                                >
                                  {copiedTurnId === turn.id ? (
                                    <>
                                      <Check className="h-3 w-3 text-emerald-600" />
                                      Copied
                                    </>
                                  ) : (
                                    <>
                                      <Copy className="h-3 w-3" />
                                      Copy
                                    </>
                                  )}
                                </button>
                              ) : null}
                              {turn.query ? (
                                <button
                                  type="button"
                                  onClick={() => void runQuery(turn.query)}
                                  className="inline-flex items-center gap-1 rounded-full bg-[#F3F3F4] px-2.5 py-1 text-[11px] font-medium text-[#3F3F46] hover:bg-[#E7E7EA]"
                                >
                                  <RotateCcw className="h-3 w-3" />
                                  Regenerate
                                </button>
                              ) : null}
                            </div>
                          </div>
                        ) : null}
                      </div>

                      {/* Citation Mini-Cards */}
                      {turn.citations.length > 0 ? (
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                          {turn.citations.slice(0, 4).map((cit, idx) => (
                            <button
                              key={`${cit.chunk_id}-${idx}`}
                              type="button"
                              onClick={() => {
                                setDrawerCitations(turn.citations);
                                setDrawerIndex(idx);
                                setDrawerOpen(true);
                              }}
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
                })}
              </div>
            )}
          </div>

          {/* ChatGPT-Style Bottom Composer with Voice Mic + Stop Generating */}
          <form
            onSubmit={handleSubmit}
            className="relative z-10 mx-auto flex w-full max-w-3xl items-end gap-2 rounded-[26px] bg-white px-4 py-2 shadow-[0_12px_32px_-8px_rgba(0,0,0,0.14)]"
          >
            <textarea
              ref={composerRef}
              rows={1}
              value={queryInput}
              onChange={(e) => setQueryInput(e.target.value)}
              onKeyDown={handleComposerKeyDown}
              placeholder={
                isListening
                  ? "Listening... speak your question"
                  : activeTeam
                    ? `Message ${activeTeam.name} AI (Enter to send, Shift+Enter for new line)...`
                    : "Select or create a team first..."
              }
              disabled={!activeTeam}
              className="max-h-32 min-h-[36px] flex-1 resize-none border-0 bg-transparent py-2 text-xs text-[#141415] placeholder:text-[#71717A] focus:outline-none sm:text-sm"
            />

            <button
              type="button"
              onClick={toggleMicrophone}
              disabled={!activeTeam}
              aria-label={isListening ? "Stop voice input" : "Start voice input"}
              title={isListening ? "Stop listening" : "Voice input (Mic)"}
              className={cn(
                "inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-all",
                isListening
                  ? "animate-pulse bg-[#E85D3F] text-white shadow-md"
                  : "bg-[#F3F3F4] text-[#3F3F46] hover:bg-[#E7E7EA]",
              )}
            >
              {isListening ? (
                <MicOff className="h-4 w-4" />
              ) : (
                <Mic className="h-4 w-4" />
              )}
            </button>

            {isAnyStreaming ? (
              <button
                type="button"
                onClick={handleStopGenerating}
                aria-label="Stop generating"
                className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-[#18181B] px-3.5 text-xs font-semibold text-white transition-colors hover:bg-[#E85D3F]"
              >
                <Square className="h-3 w-3 fill-current" />
                <span>Stop</span>
              </button>
            ) : (
              <button
                type="submit"
                disabled={!activeTeam || !queryInput.trim()}
                aria-label="Send message"
                className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-[#18181B] px-3.5 text-xs font-semibold text-white transition-colors hover:bg-[#E85D3F] disabled:pointer-events-none disabled:opacity-40"
              >
                <Send className="h-3.5 w-3.5" />
                <span>Send</span>
              </button>
            )}
          </form>
        </section>
      </div>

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
