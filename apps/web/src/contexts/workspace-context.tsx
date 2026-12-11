"use client";

import * as React from "react";
import {
  accessRequestsApi,
  ApiClientError,
  authApi,
  getApiBaseUrl,
  getStoredActiveTeamId,
  getStoredToken,
  setStoredActiveTeamId,
  setStoredToken,
  teamsApi,
} from "@/lib/api";
import { consumeSseResponse } from "@/lib/sse";
import type {
  AccessRequestCreatedEvent,
  AccessRequestDecidedEvent,
  AddTeamMemberRequest,
  CreateTeamRequest,
  DocumentStatusChangedEvent,
  FeedCommentCreatedEvent,
  FeedPostAdoptedEvent,
  FeedPostCreatedEvent,
  LoginRequest,
  RegisterRequest,
  TeamMemberOut,
  TeamOut,
  UserOut,
} from "@/types/api";

export type NotificationStreamEvent =
  | { type: "access_request_created"; data: AccessRequestCreatedEvent }
  | { type: "access_request_decided"; data: AccessRequestDecidedEvent }
  | { type: "document_status_changed"; data: DocumentStatusChangedEvent }
  | { type: "feed_post_created"; data: FeedPostCreatedEvent }
  | { type: "feed_comment_created"; data: FeedCommentCreatedEvent }
  | { type: "feed_post_adopted"; data: FeedPostAdoptedEvent };

export interface ToastNotice {
  id: string;
  title: string;
  description?: string;
  tone: "info" | "success" | "warning" | "error";
}

type NotificationListener = (event: NotificationStreamEvent) => void;

export type ThemeOption = "stone" | "midnight" | "paper";
export type FontSizeOption = "sm" | "md" | "lg";

const APPEARANCE_STORAGE_KEY = "teamrag_appearance_v1";

interface WorkspaceContextValue {
  user: UserOut | null;
  token: string | null;
  isHydrating: boolean;
  teams: TeamOut[];
  activeTeam: TeamOut | null;
  pendingInboxCount: number;
  sseConnected: boolean;
  toasts: ToastNotice[];
  theme: ThemeOption;
  fontSize: FontSizeOption;
  setTheme: (theme: ThemeOption) => void;
  setFontSize: (fontSize: FontSizeOption) => void;
  resetAppearance: () => void;
  chatbotOpen: boolean;
  pendingChatbotPrompt: string | null;
  openChatbot: (initialPrompt?: string) => void;
  closeChatbot: () => void;
  clearPendingChatbotPrompt: () => void;
  dismissToast: (id: string) => void;
  pushToast: (toast: Omit<ToastNotice, "id">) => void;
  setActiveTeamId: (teamId: string) => void;
  login: (payload: LoginRequest) => Promise<void>;
  register: (payload: RegisterRequest) => Promise<void>;
  logout: () => void;
  refreshTeams: () => Promise<TeamOut[]>;
  refreshInboxCount: () => Promise<void>;
  createTeam: (payload: CreateTeamRequest) => Promise<TeamOut>;
  addTeamMember: (
    teamId: string,
    payload: AddTeamMemberRequest,
  ) => Promise<TeamMemberOut>;
  subscribeNotifications: (listener: NotificationListener) => () => void;
}

const WorkspaceContext = React.createContext<WorkspaceContextValue | undefined>(
  undefined,
);

export function WorkspaceProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = React.useState<UserOut | null>(null);
  const [token, setToken] = React.useState<string | null>(null);
  const [isHydrating, setIsHydrating] = React.useState(true);
  const [teams, setTeams] = React.useState<TeamOut[]>([]);
  const [activeTeamId, setActiveTeamIdState] = React.useState<string | null>(
    null,
  );
  const [pendingInboxCount, setPendingInboxCount] = React.useState(0);
  const [sseConnected, setSseConnected] = React.useState(false);
  const [toasts, setToasts] = React.useState<ToastNotice[]>([]);
  const [theme, setThemeState] = React.useState<ThemeOption>("stone");
  const [fontSize, setFontSizeState] = React.useState<FontSizeOption>("md");
  const [chatbotOpen, setChatbotOpen] = React.useState(false);

  React.useEffect(() => {
    try {
      const raw = window.localStorage.getItem(APPEARANCE_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as {
          theme?: ThemeOption;
          fontSize?: FontSizeOption;
        };
        if (
          parsed.theme === "stone" ||
          parsed.theme === "midnight" ||
          parsed.theme === "paper"
        ) {
          setThemeState(parsed.theme);
        }
        if (
          parsed.fontSize === "sm" ||
          parsed.fontSize === "md" ||
          parsed.fontSize === "lg"
        ) {
          setFontSizeState(parsed.fontSize);
        }
      }
    } catch {
      // Ignore storage read errors
    }
  }, []);

  React.useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = theme;
    root.dataset.fontSize = fontSize;
    try {
      window.localStorage.setItem(
        APPEARANCE_STORAGE_KEY,
        JSON.stringify({ theme, fontSize }),
      );
    } catch {
      // Ignore storage write errors
    }
  }, [theme, fontSize]);

  const setTheme = React.useCallback((next: ThemeOption) => {
    setThemeState(next);
  }, []);

  const setFontSize = React.useCallback((next: FontSizeOption) => {
    setFontSizeState(next);
  }, []);

  const resetAppearance = React.useCallback(() => {
    setThemeState("stone");
    setFontSizeState("md");
  }, []);
  const [pendingChatbotPrompt, setPendingChatbotPrompt] = React.useState<
    string | null
  >(null);

  const openChatbot = React.useCallback((initialPrompt?: string) => {
    if (initialPrompt && initialPrompt.trim()) {
      setPendingChatbotPrompt(initialPrompt.trim());
    }
    setChatbotOpen(true);
  }, []);

  const closeChatbot = React.useCallback(() => {
    setChatbotOpen(false);
  }, []);

  const clearPendingChatbotPrompt = React.useCallback(() => {
    setPendingChatbotPrompt(null);
  }, []);

  const listenersRef = React.useRef<Set<NotificationListener>>(new Set());

  const dismissToast = React.useCallback((id: string) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const pushToast = React.useCallback((toast: Omit<ToastNotice, "id">) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    setToasts((prev) => [...prev.slice(-3), { ...toast, id }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 6000);
  }, []);

  const subscribeNotifications = React.useCallback(
    (listener: NotificationListener) => {
      listenersRef.current.add(listener);
      return () => {
        listenersRef.current.delete(listener);
      };
    },
    [],
  );

  const selectInitialTeam = React.useCallback((teamList: TeamOut[]) => {
    const savedId = getStoredActiveTeamId();
    if (savedId && teamList.some((t) => t.id === savedId)) {
      setActiveTeamIdState(savedId);
      return;
    }
    const first = teamList[0]?.id ?? null;
    setActiveTeamIdState(first);
    setStoredActiveTeamId(first);
  }, []);

  const refreshTeams = React.useCallback(async (): Promise<TeamOut[]> => {
    const res = await teamsApi.list();
    setTeams(res.teams);
    selectInitialTeam(res.teams);
    return res.teams;
  }, [selectInitialTeam]);

  const refreshInboxCount = React.useCallback(async () => {
    if (!getStoredToken()) {
      setPendingInboxCount(0);
      return;
    }
    try {
      const res = await accessRequestsApi.inbox({ status: "PENDING" });
      setPendingInboxCount(res.requests.length);
    } catch {
      // Keep previous count if transient failure
    }
  }, []);

  const hydrateSession = React.useCallback(
    async (authToken: string) => {
      const [me, teamRes] = await Promise.all([
        authApi.me(authToken),
        teamsApi.list(authToken),
      ]);
      setUser(me);
      setToken(authToken);
      setTeams(teamRes.teams);
      selectInitialTeam(teamRes.teams);
      try {
        const inboxRes = await accessRequestsApi.inbox({ status: "PENDING" });
        setPendingInboxCount(inboxRes.requests.length);
      } catch {
        setPendingInboxCount(0);
      }
    },
    [selectInitialTeam],
  );

  React.useEffect(() => {
    let active = true;
    async function boot() {
      const savedToken = getStoredToken();
      if (!savedToken) {
        if (active) setIsHydrating(false);
        return;
      }
      try {
        await hydrateSession(savedToken);
      } catch (err) {
        if (err instanceof ApiClientError && err.status === 401) {
          setStoredToken(null);
        }
        if (active) {
          setUser(null);
          setToken(null);
          setTeams([]);
        }
      } finally {
        if (active) setIsHydrating(false);
      }
    }
    void boot();
    return () => {
      active = false;
    };
  }, [hydrateSession]);

  // Real-time SSE notifications stream: GET /api/v1/notifications/stream
  React.useEffect(() => {
    if (!token || !user) {
      setSseConnected(false);
      return;
    }

    let cancelled = false;
    let attempt = 0;
    let controller: AbortController | null = null;
    let retryTimer: number | null = null;

    const emitToListeners = (evt: NotificationStreamEvent) => {
      listenersRef.current.forEach((listener) => {
        try {
          listener(evt);
        } catch {
          // Listener isolation
        }
      });
    };

    const connect = async () => {
      if (cancelled) return;
      controller = new AbortController();

      try {
        const response = await fetch(
          `${getApiBaseUrl()}/api/v1/notifications/stream`,
          {
            method: "GET",
            headers: {
              Authorization: `Bearer ${token}`,
              Accept: "text/event-stream",
            },
            signal: controller.signal,
          },
        );

        if (!response.ok) {
          if (response.status === 401) {
            setSseConnected(false);
            return;
          }
          throw new Error(`Notification SSE failed: ${response.status}`);
        }

        attempt = 0;
        setSseConnected(true);

        await consumeSseResponse(
          response,
          (frame) => {
            if (!frame.data) return;
            try {
              const payload = JSON.parse(frame.data);
              if (frame.event === "connected") {
                setSseConnected(true);
              } else if (frame.event === "access_request_created") {
                const data = payload as AccessRequestCreatedEvent;
                setPendingInboxCount((prev) => prev + 1);
                pushToast({
                  title: "New access request",
                  description: `${data.requester_name} requested "${data.doc_title}"`,
                  tone: "info",
                });
                emitToListeners({ type: "access_request_created", data });
              } else if (frame.event === "access_request_decided") {
                const data = payload as AccessRequestDecidedEvent;
                void refreshInboxCount();
                pushToast({
                  title:
                    data.status === "APPROVED"
                      ? "Access request approved"
                      : "Access request denied",
                  description: data.doc_title,
                  tone: data.status === "APPROVED" ? "success" : "warning",
                });
                emitToListeners({ type: "access_request_decided", data });
              } else if (frame.event === "document_status_changed") {
                const data = payload as DocumentStatusChangedEvent;
                if (data.status === "READY") {
                  pushToast({
                    title: "Document indexed",
                    description: "Ready for permission-aware Q&A.",
                    tone: "success",
                  });
                } else if (data.status === "FAILED") {
                  pushToast({
                    title: "Document indexing failed",
                    description: data.error_message ?? "Check document status.",
                    tone: "error",
                  });
                }
                emitToListeners({ type: "document_status_changed", data });
              } else if (frame.event === "feed_post_created") {
                const data = payload as FeedPostCreatedEvent;
                emitToListeners({ type: "feed_post_created", data });
              } else if (frame.event === "feed_comment_created") {
                const data = payload as FeedCommentCreatedEvent;
                pushToast({
                  title: "New comment on your innovation",
                  description: `${data.author_name}: ${data.body}`,
                  tone: "info",
                });
                emitToListeners({ type: "feed_comment_created", data });
              } else if (frame.event === "feed_post_adopted") {
                const data = payload as FeedPostAdoptedEvent;
                pushToast({
                  title: "Team adopted your document",
                  description: `${data.adopter_name} saved it to their Vector DB.`,
                  tone: "success",
                });
                emitToListeners({ type: "feed_post_adopted", data });
              }
            } catch {
              // Ignore non-JSON heartbeat/comment frames
            }
          },
          controller.signal,
        );
      } catch {
        // Handled below via reconnect backoff
      } finally {
        setSseConnected(false);
        if (!cancelled) {
          attempt += 1;
          const delayMs = Math.min(15000, 1000 * Math.pow(2, Math.min(attempt, 4)));
          retryTimer = window.setTimeout(() => {
            void connect();
          }, delayMs);
        }
      }
    };

    void connect();

    return () => {
      cancelled = true;
      if (retryTimer !== null) {
        window.clearTimeout(retryTimer);
      }
      controller?.abort();
    };
  }, [token, user, pushToast, refreshInboxCount]);

  const setActiveTeamId = React.useCallback((teamId: string) => {
    setActiveTeamIdState(teamId);
    setStoredActiveTeamId(teamId);
  }, []);

  const login = React.useCallback(
    async (payload: LoginRequest) => {
      const auth = await authApi.login(payload);
      setStoredToken(auth.access_token);
      setUser(auth.user);
      setToken(auth.access_token);
      await hydrateSession(auth.access_token);
    },
    [hydrateSession],
  );

  const register = React.useCallback(
    async (payload: RegisterRequest) => {
      const auth = await authApi.register(payload);
      setStoredToken(auth.access_token);
      setUser(auth.user);
      setToken(auth.access_token);
      await hydrateSession(auth.access_token);
    },
    [hydrateSession],
  );

  const logout = React.useCallback(() => {
    setStoredToken(null);
    setStoredActiveTeamId(null);
    setToken(null);
    setUser(null);
    setTeams([]);
    setActiveTeamIdState(null);
    setPendingInboxCount(0);
    setSseConnected(false);
  }, []);

  const createTeam = React.useCallback(
    async (payload: CreateTeamRequest): Promise<TeamOut> => {
      const created = await teamsApi.create(payload);
      setTeams((prev) => [created, ...prev]);
      setActiveTeamId(created.id);
      pushToast({
        title: "Team created",
        description: `Switched workspace to ${created.name}`,
        tone: "success",
      });
      return created;
    },
    [setActiveTeamId, pushToast],
  );

  const addTeamMember = React.useCallback(
    async (
      teamId: string,
      payload: AddTeamMemberRequest,
    ): Promise<TeamMemberOut> => {
      const member = await teamsApi.addMember(teamId, payload);
      pushToast({
        title: "Member added",
        description: `${member.display_name} (${member.role}) joined the team.`,
        tone: "success",
      });
      return member;
    },
    [pushToast],
  );

  const activeTeam = React.useMemo(
    () => teams.find((t) => t.id === activeTeamId) ?? teams[0] ?? null,
    [teams, activeTeamId],
  );

  const value = React.useMemo<WorkspaceContextValue>(
    () => ({
      user,
      token,
      isHydrating,
      teams,
      activeTeam,
      pendingInboxCount,
      sseConnected,
      toasts,
      theme,
      fontSize,
      setTheme,
      setFontSize,
      resetAppearance,
      chatbotOpen,
      pendingChatbotPrompt,
      openChatbot,
      closeChatbot,
      clearPendingChatbotPrompt,
      dismissToast,
      pushToast,
      setActiveTeamId,
      login,
      register,
      logout,
      refreshTeams,
      refreshInboxCount,
      createTeam,
      addTeamMember,
      subscribeNotifications,
    }),
    [
      user,
      token,
      isHydrating,
      teams,
      activeTeam,
      pendingInboxCount,
      sseConnected,
      toasts,
      theme,
      fontSize,
      setTheme,
      setFontSize,
      resetAppearance,
      chatbotOpen,
      pendingChatbotPrompt,
      openChatbot,
      closeChatbot,
      clearPendingChatbotPrompt,
      dismissToast,
      pushToast,
      setActiveTeamId,
      login,
      register,
      logout,
      refreshTeams,
      refreshInboxCount,
      createTeam,
      addTeamMember,
      subscribeNotifications,
    ],
  );

  return (
    <WorkspaceContext.Provider value={value}>
      {children}
    </WorkspaceContext.Provider>
  );
}

export function useWorkspace(): WorkspaceContextValue {
  const ctx = React.useContext(WorkspaceContext);
  if (!ctx) {
    throw new Error("useWorkspace must be used within a WorkspaceProvider");
  }
  return ctx;
}
