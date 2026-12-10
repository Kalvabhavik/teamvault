"use client";

import * as React from "react";
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  FileText,
  Globe,
  KeyRound,
  Loader2,
  Lock,
  RefreshCw,
  Search,
  Upload,
} from "lucide-react";
import { WorkspaceShell } from "@/components/workspace-shell";
import { UploadDocumentModal } from "@/components/upload-document-modal";
import { Badge, type BadgeVariant } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Tooltip } from "@/components/ui/tooltip";
import { useWorkspace } from "@/contexts/workspace-context";
import { accessRequestsApi, ApiClientError, documentsApi } from "@/lib/api";
import { cn, formatBytes, formatRelativeTime } from "@/lib/utils";
import type {
  DocumentOut,
  DocumentStatus,
  DocumentVisibility,
} from "@/types/api";

const STATUS_BADGE_MAP: Record<
  DocumentStatus,
  { variant: BadgeVariant; label: string }
> = {
  PENDING: { variant: "secondary", label: "PENDING" },
  INDEXING: { variant: "info", label: "INDEXING" },
  READY: { variant: "success", label: "READY" },
  FAILED: { variant: "danger", label: "FAILED" },
};

function renderStatusIcon(status: DocumentStatus) {
  switch (status) {
    case "PENDING":
      return <Clock className="h-3 w-3" />;
    case "INDEXING":
      return <Loader2 className="h-3 w-3 animate-spin" />;
    case "READY":
      return <CheckCircle2 className="h-3 w-3" />;
    case "FAILED":
      return <AlertCircle className="h-3 w-3" />;
  }
}

export default function DocumentsPage() {
  const { activeTeam, user, subscribeNotifications, pushToast } =
    useWorkspace();

  const [documents, setDocuments] = React.useState<DocumentOut[]>([]);
  const [total, setTotal] = React.useState(0);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  const [search, setSearch] = React.useState("");
  const [visibilityFilter, setVisibilityFilter] = React.useState<
    "ALL" | DocumentVisibility
  >("ALL");
  const [statusFilter, setStatusFilter] = React.useState<
    "ALL" | DocumentStatus
  >("ALL");

  const [uploadOpen, setUploadOpen] = React.useState(false);
  const [updatingId, setUpdatingId] = React.useState<string | null>(null);
  const [requestingDocId, setRequestingDocId] = React.useState<string | null>(
    null,
  );

  const fetchDocuments = React.useCallback(async () => {
    if (!activeTeam) {
      setDocuments([]);
      setTotal(0);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await documentsApi.list({
        teamId: activeTeam.id,
        visibility: visibilityFilter === "ALL" ? undefined : visibilityFilter,
        status: statusFilter === "ALL" ? undefined : statusFilter,
        limit: 100,
      });
      setDocuments(res.documents);
      setTotal(res.total);
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : "Failed to load team documents.",
      );
    } finally {
      setLoading(false);
    }
  }, [activeTeam, visibilityFilter, statusFilter]);

  React.useEffect(() => {
    void fetchDocuments();
  }, [fetchDocuments]);

  React.useEffect(() => {
    const unsubscribe = subscribeNotifications((event) => {
      if (event.type !== "document_status_changed") return;
      const update = event.data;
      setDocuments((prev) =>
        prev.map((doc) =>
          doc.id === update.doc_id
            ? {
                ...doc,
                status: update.status,
                page_count:
                  update.page_count !== undefined
                    ? update.page_count
                    : doc.page_count,
                chunk_count:
                  update.chunk_count !== undefined
                    ? update.chunk_count
                    : doc.chunk_count,
                error_message:
                  update.error_message !== undefined
                    ? update.error_message
                    : doc.error_message,
              }
            : doc,
        ),
      );
    });
    return unsubscribe;
  }, [subscribeNotifications]);

  const handleToggleVisibility = async (
    doc: DocumentOut,
    nextVisibility: DocumentVisibility,
    nextDiscoverable: boolean,
  ) => {
    setUpdatingId(doc.id);
    try {
      const updated = await documentsApi.updateVisibility(doc.id, {
        visibility: nextVisibility,
        discoverable: nextVisibility === "private" ? nextDiscoverable : false,
      });
      setDocuments((prev) =>
        prev.map((item) => (item.id === doc.id ? updated : item)),
      );
      pushToast({
        title: "Visibility updated",
        description: `"${updated.title}" is now ${updated.visibility}${
          updated.visibility === "private"
            ? updated.discoverable
              ? " (discoverable)"
              : " (hidden)"
            : ""
        }.`,
        tone: "success",
      });
    } catch (err) {
      pushToast({
        title: "Unable to update visibility",
        description:
          err instanceof ApiClientError
            ? err.message
            : "Only the document owner can change visibility.",
        tone: "error",
      });
    } finally {
      setUpdatingId(null);
    }
  };

  const handleRequestAccess = async (doc: DocumentOut) => {
    setRequestingDocId(doc.id);
    try {
      await accessRequestsApi.create({ doc_id: doc.id });
      pushToast({
        title: "Access request sent",
        description: `Sent permission request for "${doc.title}" to ${doc.owner_name}.`,
        tone: "info",
      });
    } catch (err) {
      pushToast({
        title: "Request failed",
        description:
          err instanceof ApiClientError
            ? err.message
            : "Could not request access.",
        tone: "error",
      });
    } finally {
      setRequestingDocId(null);
    }
  };

  const filteredDocs = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return documents;
    return documents.filter(
      (d) =>
        d.title.toLowerCase().includes(q) ||
        d.filename.toLowerCase().includes(q) ||
        d.owner_name.toLowerCase().includes(q),
    );
  }, [documents, search]);

  return (
    <WorkspaceShell onUploadClick={() => setUploadOpen(true)}>
      <div className="space-y-5">
        {/* Page Header */}
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <h1 className="text-2xl font-black uppercase tracking-tight text-black">
              Document Library
            </h1>
            <p className="mt-0.5 font-mono text-xs font-medium text-neutral-700">
              {total} documents in {activeTeam?.name}. Live ingestion status and
              OpenFGA visibility controls.
            </p>
          </div>
          <div className="flex items-center gap-2.5">
            <Button
              variant="outline"
              size="sm"
              onClick={() => void fetchDocuments()}
              disabled={loading}
            >
              <RefreshCw
                className={cn("h-3.5 w-3.5", loading && "animate-spin")}
              />
              Refresh
            </Button>
            <Button
              size="sm"
              onClick={() => setUploadOpen(true)}
              className="hidden lg:inline-flex"
            >
              <Upload className="h-3.5 w-3.5" />
              Upload File
            </Button>
          </div>
        </div>

        {/* Filter Tabs & Search */}
        <Card>
          <CardContent className="flex flex-col gap-3 p-3.5 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-2.5">
              <div
                role="tablist"
                aria-label="Filter by document visibility"
                className="inline-flex items-center border-2 border-black bg-[#F4F1EA] p-0.5 text-xs"
              >
                {(
                  [
                    { key: "ALL", label: "All" },
                    { key: "public", label: "Public" },
                    { key: "private", label: "Private" },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.key}
                    type="button"
                    role="tab"
                    aria-selected={visibilityFilter === tab.key}
                    onClick={() => setVisibilityFilter(tab.key)}
                    className={cn(
                      "px-3 py-1.5 font-mono text-xs font-bold uppercase transition-colors",
                      visibilityFilter === tab.key
                        ? "border-2 border-black bg-[#FFE500] text-black shadow-[2px_2px_0px_0px_#000]"
                        : "border-2 border-transparent text-neutral-700 hover:text-black",
                    )}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <select
                value={statusFilter}
                onChange={(e) =>
                  setStatusFilter(e.target.value as "ALL" | DocumentStatus)
                }
                aria-label="Filter by ingestion status"
                className="h-9 border-2 border-black bg-white px-3 font-mono text-xs font-bold uppercase text-black focus:shadow-[3px_3px_0px_0px_#000] focus:outline-none"
              >
                <option value="ALL">All Statuses</option>
                <option value="PENDING">PENDING</option>
                <option value="INDEXING">INDEXING</option>
                <option value="READY">READY</option>
                <option value="FAILED">FAILED</option>
              </select>
            </div>

            <div className="relative w-full sm:max-w-xs">
              <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-black" />
              <Input
                placeholder="Search title, filename, or owner..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="pl-9"
              />
            </div>
          </CardContent>
        </Card>

        {error ? (
          <div className="border-2 border-black bg-[#FF6B6B] px-4 py-3 text-xs font-bold text-black shadow-[3px_3px_0px_0px_#000]">
            {error}
          </div>
        ) : null}

        {/* Documents List */}
        {loading ? (
          <div className="flex items-center justify-center border-2 border-black bg-white py-16 shadow-[4px_4px_0px_0px_#000]">
            <Loader2 className="mr-2 h-5 w-5 animate-spin text-black" />
            <span className="font-mono text-xs font-bold uppercase text-black">
              Loading documents...
            </span>
          </div>
        ) : filteredDocs.length === 0 ? (
          <Card className="border-dashed">
            <CardContent className="flex flex-col items-center justify-center py-14 text-center">
              <div className="flex h-12 w-12 items-center justify-center border-2 border-black bg-[#FFE500] text-black shadow-[3px_3px_0px_0px_#000]">
                <FileText className="h-5 w-5" />
              </div>
              <h3 className="mt-4 text-sm font-black uppercase text-black">
                No documents match this view
              </h3>
              <p className="mt-1.5 max-w-sm text-xs font-medium text-neutral-700">
                Upload a PDF, DOCX, Markdown, or TXT file with Public or Private
                visibility controls.
              </p>
              <Button
                size="sm"
                className="mt-5"
                onClick={() => setUploadOpen(true)}
              >
                <Upload className="h-3.5 w-3.5" />
                Upload First Document
              </Button>
            </CardContent>
          </Card>
        ) : (
          <div className="grid grid-cols-1 gap-3.5">
            {filteredDocs.map((doc) => {
              const isOwner = user?.id === doc.owner_id;
              const statusBadge = STATUS_BADGE_MAP[doc.status];
              const isUpdating = updatingId === doc.id;

              return (
                <Card key={doc.id}>
                  <CardContent className="flex flex-col justify-between gap-4 p-4 lg:flex-row lg:items-center">
                    {/* Left: Title & Metadata */}
                    <div className="min-w-0 flex-1 space-y-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <FileText className="h-4 w-4 shrink-0 text-black" />
                        <h3 className="truncate text-sm font-black text-black">
                          {doc.title}
                        </h3>
                        <Badge variant={statusBadge.variant}>
                          {renderStatusIcon(doc.status)}
                          {statusBadge.label}
                        </Badge>
                        {doc.visibility === "public" ? (
                          <Badge variant="success">
                            <Globe className="h-3 w-3" />
                            Public
                          </Badge>
                        ) : (
                          <Badge variant="warning">
                            <Lock className="h-3 w-3" />
                            Private
                          </Badge>
                        )}
                        {doc.visibility === "private" ? (
                          <Badge variant="outline">
                            {doc.discoverable ? (
                              <>
                                <Eye className="h-3 w-3" />
                                Discoverable
                              </>
                            ) : (
                              <>
                                <EyeOff className="h-3 w-3" />
                                Hidden
                              </>
                            )}
                          </Badge>
                        ) : null}
                      </div>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-medium text-neutral-700">
                        <span>
                          Owner:{" "}
                          <span className="font-bold text-black">
                            {doc.owner_name}
                            {isOwner ? " (you)" : ""}
                          </span>
                        </span>
                        <span className="font-mono text-[11px] font-bold text-black">
                          {doc.filename}
                        </span>
                        <span className="font-mono text-[11px]">
                          {formatBytes(doc.file_size_bytes)}
                        </span>
                        {doc.page_count !== null ? (
                          <span className="font-mono text-[11px]">
                            {doc.page_count} pages
                          </span>
                        ) : null}
                        <span className="font-mono text-[11px]">
                          {doc.chunk_count} chunks
                        </span>
                        <span>Updated {formatRelativeTime(doc.updated_at)}</span>
                      </div>

                      {doc.status === "FAILED" && doc.error_message ? (
                        <div className="border-2 border-black bg-[#FF6B6B] px-3 py-1.5 text-xs font-bold text-black">
                          Ingestion error: {doc.error_message}
                        </div>
                      ) : null}
                    </div>

                    {/* Right: Owner Visibility Controls or Teammate Action */}
                    <div className="flex flex-wrap items-center gap-3 border-t-2 border-black pt-3 lg:border-t-0 lg:pt-0">
                      {isOwner ? (
                        <>
                          <div className="flex items-center border-2 border-black bg-[#F4F1EA] p-0.5 text-xs">
                            <button
                              type="button"
                              disabled={isUpdating}
                              onClick={() =>
                                doc.visibility !== "public" &&
                                void handleToggleVisibility(
                                  doc,
                                  "public",
                                  false,
                                )
                              }
                              className={cn(
                                "px-2.5 py-1 font-mono text-[11px] font-bold uppercase transition-colors",
                                doc.visibility === "public"
                                  ? "border-2 border-black bg-[#7DF9AA] text-black shadow-[2px_2px_0px_0px_#000]"
                                  : "border-2 border-transparent text-neutral-700 hover:text-black",
                              )}
                            >
                              Public
                            </button>
                            <button
                              type="button"
                              disabled={isUpdating}
                              onClick={() =>
                                doc.visibility !== "private" &&
                                void handleToggleVisibility(
                                  doc,
                                  "private",
                                  true,
                                )
                              }
                              className={cn(
                                "px-2.5 py-1 font-mono text-[11px] font-bold uppercase transition-colors",
                                doc.visibility === "private"
                                  ? "border-2 border-black bg-[#FFBE3B] text-black shadow-[2px_2px_0px_0px_#000]"
                                  : "border-2 border-transparent text-neutral-700 hover:text-black",
                              )}
                            >
                              Private
                            </button>
                          </div>

                          {doc.visibility === "private" ? (
                            <div className="flex items-center gap-2 border-2 border-black bg-white px-2.5 py-1.5">
                              <span className="font-mono text-[11px] font-bold uppercase text-black">
                                Discoverable
                              </span>
                              <Tooltip content="When enabled, unauthorized teammates see only the title & owner name so they can request access. Never file content." />
                              <Switch
                                checked={doc.discoverable}
                                disabled={isUpdating}
                                onCheckedChange={(checked) =>
                                  void handleToggleVisibility(
                                    doc,
                                    "private",
                                    checked,
                                  )
                                }
                                aria-label={`Toggle discoverable for ${doc.title}`}
                              />
                            </div>
                          ) : null}
                        </>
                      ) : doc.visibility === "private" ? (
                        <Button
                          size="sm"
                          variant="default"
                          disabled={requestingDocId === doc.id}
                          onClick={() => void handleRequestAccess(doc)}
                        >
                          <KeyRound className="h-3.5 w-3.5" />
                          {requestingDocId === doc.id
                            ? "Requesting..."
                            : "Request Access"}
                        </Button>
                      ) : null}
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        )}
      </div>

      <UploadDocumentModal
        open={uploadOpen}
        onOpenChange={setUploadOpen}
        onUploaded={(newDoc) => {
          setDocuments((prev) => {
            const exists = prev.some((d) => d.id === newDoc.id);
            if (exists) {
              return prev.map((d) => (d.id === newDoc.id ? newDoc : d));
            }
            setTotal((t) => t + 1);
            return [newDoc, ...prev];
          });
        }}
      />
    </WorkspaceShell>
  );
}
