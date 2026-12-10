"use client";

import * as React from "react";
import {
  Check,
  Clock,
  Inbox,
  Loader2,
  Quote,
  RefreshCw,
  Send,
  ShieldCheck,
  User,
  X,
} from "lucide-react";
import { WorkspaceShell } from "@/components/workspace-shell";
import { Badge, type BadgeVariant } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { useWorkspace } from "@/contexts/workspace-context";
import { accessRequestsApi, ApiClientError } from "@/lib/api";
import { cn, formatRelativeTime } from "@/lib/utils";
import type { AccessRequestOut, AccessRequestStatus } from "@/types/api";

const STATUS_BADGE: Record<
  AccessRequestStatus,
  { variant: BadgeVariant; label: string }
> = {
  PENDING: { variant: "warning", label: "PENDING" },
  APPROVED: { variant: "success", label: "APPROVED" },
  DENIED: { variant: "danger", label: "DENIED" },
  EXPIRED: { variant: "secondary", label: "EXPIRED" },
  REVOKED: { variant: "secondary", label: "REVOKED" },
};

type DurationValue = "permanent" | "24" | "168";

const DURATION_OPTIONS: {
  value: DurationValue;
  label: string;
  hours: number | null;
}[] = [
  { value: "permanent", label: "Permanent", hours: null },
  { value: "24", label: "24 hours", hours: 24 },
  { value: "168", label: "7 days", hours: 168 },
];

export default function RequestsInboxPage() {
  const {
    activeTeam,
    subscribeNotifications,
    refreshInboxCount,
    pushToast,
  } = useWorkspace();

  const [tab, setTab] = React.useState<"inbox" | "sent">("inbox");
  const [statusFilter, setStatusFilter] = React.useState<
    "ALL" | AccessRequestStatus
  >("ALL");

  const [inboxRequests, setInboxRequests] = React.useState<AccessRequestOut[]>(
    [],
  );
  const [sentRequests, setSentRequests] = React.useState<AccessRequestOut[]>(
    [],
  );
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  const [durationMap, setDurationMap] = React.useState<
    Record<string, DurationValue>
  >({});
  const [decidingId, setDecidingId] = React.useState<string | null>(null);

  const fetchRequests = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = {
        teamId: activeTeam?.id,
        status: statusFilter === "ALL" ? undefined : statusFilter,
      };
      const [inboxRes, sentRes] = await Promise.all([
        accessRequestsApi.inbox(params),
        accessRequestsApi.sent(params),
      ]);
      setInboxRequests(inboxRes.requests);
      setSentRequests(sentRes.requests);
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : "Failed to load access requests.",
      );
    } finally {
      setLoading(false);
    }
  }, [activeTeam?.id, statusFilter]);

  React.useEffect(() => {
    void fetchRequests();
  }, [fetchRequests]);

  React.useEffect(() => {
    const unsubscribe = subscribeNotifications((event) => {
      if (
        event.type === "access_request_created" ||
        event.type === "access_request_decided"
      ) {
        void fetchRequests();
      }
    });
    return unsubscribe;
  }, [subscribeNotifications, fetchRequests]);

  const handleDecide = async (
    req: AccessRequestOut,
    decision: "approve" | "deny",
  ) => {
    setDecidingId(req.id);
    const chosen = durationMap[req.id] ?? "permanent";
    const expiresInHours =
      decision === "approve"
        ? (DURATION_OPTIONS.find((d) => d.value === chosen)?.hours ?? null)
        : undefined;

    try {
      const updated = await accessRequestsApi.decide(req.id, {
        decision,
        ...(decision === "approve" ? { expires_in_hours: expiresInHours } : {}),
      });

      setInboxRequests((prev) =>
        prev.map((item) => (item.id === req.id ? updated : item)),
      );
      await refreshInboxCount();

      pushToast({
        title:
          decision === "approve" ? "Access approved" : "Access request denied",
        description:
          decision === "approve"
            ? `${req.requester_name} can now query "${req.doc_title}".`
            : `Denied ${req.requester_name}'s request for "${req.doc_title}".`,
        tone: decision === "approve" ? "success" : "warning",
      });
    } catch (err) {
      pushToast({
        title: "Decision failed",
        description:
          err instanceof ApiClientError
            ? err.message
            : "Could not record decision.",
        tone: "error",
      });
    } finally {
      setDecidingId(null);
    }
  };

  const activeList = tab === "inbox" ? inboxRequests : sentRequests;
  const pendingInbox = inboxRequests.filter(
    (r) => r.status === "PENDING",
  ).length;

  return (
    <WorkspaceShell>
      <div className="space-y-5">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-[#141415]">
              Owner Approvals Inbox
            </h1>
            <p className="mt-0.5 text-xs text-[#71717A]">
              Review incoming private-document requests (writes OpenFGA{" "}
              <code className="rounded-md bg-[#E7E7E9] px-1.5 py-0.5 font-mono text-[11px] text-[#141415]">
                approved_viewer
              </code>{" "}
              grants) and track your sent requests.
            </p>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void fetchRequests()}
            disabled={loading}
          >
            <RefreshCw
              className={cn("h-3.5 w-3.5", loading && "animate-spin")}
            />
            Refresh
          </Button>
        </div>

        {/* Segmented Inbox / Sent Tabs & Status Filter */}
        <div className="flex flex-col justify-between gap-3 rounded-[22px] bg-[#E7E7E9] p-3.5 sm:flex-row sm:items-center">
          <div
            role="tablist"
            aria-label="Request view tabs"
            className="inline-flex rounded-full bg-[#D8D8DC] p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={tab === "inbox"}
              onClick={() => setTab("inbox")}
              className={cn(
                "inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 text-xs font-medium transition-all",
                tab === "inbox"
                  ? "bg-white text-[#141415] shadow-sm"
                  : "text-[#52525B] hover:text-[#141415]",
              )}
            >
              <Inbox className="h-3.5 w-3.5 text-[#E85D3F]" />
              <span>Inbox</span>
              {pendingInbox > 0 ? (
                <span className="rounded-full bg-[#E85D3F] px-1.5 py-0.5 text-[10px] font-bold text-white">
                  {pendingInbox}
                </span>
              ) : null}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "sent"}
              onClick={() => setTab("sent")}
              className={cn(
                "inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 text-xs font-medium transition-all",
                tab === "sent"
                  ? "bg-white text-[#141415] shadow-sm"
                  : "text-[#52525B] hover:text-[#141415]",
              )}
            >
              <Send className="h-3.5 w-3.5 text-[#52525B]" />
              <span>Sent ({sentRequests.length})</span>
            </button>
          </div>

          <select
            value={statusFilter}
            onChange={(e) =>
              setStatusFilter(e.target.value as "ALL" | AccessRequestStatus)
            }
            aria-label="Filter requests by status"
            className="h-9 rounded-full border border-black/10 bg-white px-3.5 text-xs font-medium text-[#141415] shadow-sm focus:outline-none focus:ring-2 focus:ring-[#E85D3F]/40"
          >
            <option value="ALL">All Statuses</option>
            <option value="PENDING">PENDING</option>
            <option value="APPROVED">APPROVED</option>
            <option value="DENIED">DENIED</option>
            <option value="EXPIRED">EXPIRED</option>
            <option value="REVOKED">REVOKED</option>
          </select>
        </div>

        {error ? (
          <div className="rounded-[20px] bg-rose-500/12 px-4 py-3 text-xs font-medium text-rose-800">
            {error}
          </div>
        ) : null}

        {loading ? (
          <div className="flex items-center justify-center rounded-[22px] bg-white py-16 shadow-sm">
            <Loader2 className="mr-2 h-5 w-5 animate-spin text-[#E85D3F]" />
            <span className="text-sm text-[#71717A]">Loading requests...</span>
          </div>
        ) : activeList.length === 0 ? (
          <Card>
            <CardContent className="flex flex-col items-center justify-center py-14 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-[#E85D3F]/12 text-[#E85D3F]">
                <ShieldCheck className="h-5 w-5" />
              </div>
              <h3 className="mt-3 text-sm font-semibold text-[#141415]">
                {tab === "inbox"
                  ? "No incoming access requests"
                  : "No sent access requests"}
              </h3>
              <p className="mt-1 max-w-sm text-xs text-[#71717A]">
                {tab === "inbox"
                  ? "When teammates request access to your locked private documents, they appear here in real time."
                  : "Requests you submit from locked Q&A cards appear here with live approval status."}
              </p>
            </CardContent>
          </Card>
        ) : (
          <div className="space-y-3">
            {activeList.map((req) => {
              const badge = STATUS_BADGE[req.status];
              const isDeciding = decidingId === req.id;
              const selectedDuration = durationMap[req.id] ?? "permanent";

              return (
                <Card
                  key={req.id}
                  className="transition-shadow hover:shadow-[0_12px_30px_-10px_rgba(0,0,0,0.1)]"
                >
                  <CardContent className="flex flex-col justify-between gap-4 p-4 lg:flex-row lg:items-center">
                    <div className="min-w-0 flex-1 space-y-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-sm font-semibold text-[#141415]">
                          {req.doc_title}
                        </h3>
                        <Badge variant={badge.variant}>{badge.label}</Badge>
                        {req.expires_at ? (
                          <Badge variant="outline">
                            <Clock className="h-3 w-3 text-[#71717A]" />
                            Expires {new Date(req.expires_at).toLocaleString()}
                          </Badge>
                        ) : req.status === "APPROVED" ? (
                          <Badge variant="outline">Permanent grant</Badge>
                        ) : null}
                      </div>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#71717A]">
                        <span className="inline-flex items-center gap-1.5">
                          <User className="h-3.5 w-3.5 text-[#71717A]" />
                          {tab === "inbox" ? "Requester:" : "Owner:"}{" "}
                          <span className="font-medium text-[#141415]">
                            {tab === "inbox"
                              ? req.requester_name
                              : req.owner_name}
                          </span>
                        </span>
                        <span>
                          Requested {formatRelativeTime(req.created_at)}
                        </span>
                        {req.decided_at ? (
                          <span>
                            Decided {formatRelativeTime(req.decided_at)}
                          </span>
                        ) : null}
                      </div>

                      {req.reason ? (
                        <blockquote className="flex items-start gap-2 rounded-2xl bg-[#F3F3F4] px-3.5 py-2.5 text-xs text-[#3F3F46]">
                          <Quote className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#E85D3F]" />
                          <span>{req.reason}</span>
                        </blockquote>
                      ) : null}
                    </div>

                    {tab === "inbox" && req.status === "PENDING" ? (
                      <div className="flex flex-wrap items-center gap-2 border-t border-black/[0.06] pt-3 lg:border-t-0 lg:pt-0">
                        <select
                          value={selectedDuration}
                          onChange={(e) =>
                            setDurationMap((prev) => ({
                              ...prev,
                              [req.id]: e.target.value as DurationValue,
                            }))
                          }
                          disabled={isDeciding}
                          aria-label={`Grant duration for ${req.doc_title}`}
                          className="h-9 rounded-full border border-black/10 bg-[#F3F3F4] px-3 text-xs font-medium text-[#141415] focus:outline-none focus:ring-2 focus:ring-[#E85D3F]/40"
                        >
                          {DURATION_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>

                        <Button
                          size="sm"
                          variant="success"
                          disabled={isDeciding}
                          onClick={() => void handleDecide(req, "approve")}
                          className="h-9"
                        >
                          <Check className="h-3.5 w-3.5" />
                          {isDeciding ? "Saving..." : "Approve"}
                        </Button>

                        <Button
                          size="sm"
                          variant="destructive"
                          disabled={isDeciding}
                          onClick={() => void handleDecide(req, "deny")}
                          className="h-9"
                        >
                          <X className="h-3.5 w-3.5" />
                          Deny
                        </Button>
                      </div>
                    ) : null}
                  </CardContent>
                </Card>
              );
            })}
          </div>
        )}
      </div>
    </WorkspaceShell>
  );
}
