"use client";

import * as React from "react";
import {
  Eye,
  EyeOff,
  FileUp,
  Globe,
  Lock,
  Sparkles,
  UploadCloud,
} from "lucide-react";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Tooltip } from "@/components/ui/tooltip";
import { ApiClientError, documentsApi } from "@/lib/api";
import { useWorkspace } from "@/contexts/workspace-context";
import { cn, formatBytes } from "@/lib/utils";
import type { DocumentUploadResponse, DocumentVisibility } from "@/types/api";

interface UploadDocumentModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onUploaded?: (doc: DocumentUploadResponse) => void;
}

const ACCEPTED_EXTENSIONS = [".pdf", ".docx", ".md", ".txt"];

export function UploadDocumentModal({
  open,
  onOpenChange,
  onUploaded,
}: UploadDocumentModalProps) {
  const { activeTeam, pushToast } = useWorkspace();
  const [file, setFile] = React.useState<File | null>(null);
  const [title, setTitle] = React.useState("");
  const [visibility, setVisibility] =
    React.useState<DocumentVisibility>("public");
  const [discoverable, setDiscoverable] = React.useState(true);
  const [dragActive, setDragActive] = React.useState(false);
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const fileInputRef = React.useRef<HTMLInputElement>(null);

  const resetForm = () => {
    setFile(null);
    setTitle("");
    setVisibility("public");
    setDiscoverable(true);
    setDragActive(false);
    setError(null);
  };

  const handleClose = (nextOpen: boolean) => {
    if (!nextOpen) resetForm();
    onOpenChange(nextOpen);
  };

  const handleSelectFile = (candidate: File | null) => {
    if (!candidate) return;
    const lower = candidate.name.toLowerCase();
    const valid = ACCEPTED_EXTENSIONS.some((ext) => lower.endsWith(ext));
    if (!valid) {
      setError("Unsupported format. Please select a PDF, DOCX, MD, or TXT file.");
      return;
    }
    setError(null);
    setFile(candidate);
    if (!title) {
      setTitle(candidate.name.replace(/\.[^.]+$/, ""));
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragActive(false);
    const dropped = e.dataTransfer.files?.[0] ?? null;
    handleSelectFile(dropped);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTeam) {
      setError("Select or create a team before uploading.");
      return;
    }
    if (!file) {
      setError("Please select a file to upload.");
      return;
    }

    setError(null);
    setSubmitting(true);
    try {
      const result = await documentsApi.upload({
        file,
        teamId: activeTeam.id,
        title: title.trim() || file.name,
        visibility,
        discoverable: visibility === "private" ? discoverable : false,
      });

      pushToast({
        title: result.deduplicated
          ? "Duplicate file detected"
          : "Document queued for indexing",
        description: result.deduplicated
          ? `Reused existing "${result.title}" in ${activeTeam.name}.`
          : `"${result.title}" is now ${result.status}. Live updates stream automatically.`,
        tone: result.deduplicated ? "info" : "success",
      });

      onUploaded?.(result);
      handleClose(false);
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : "Upload failed. Check your connection and try again.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={handleClose}
      title="Upload document to knowledge base"
      description={
        activeTeam
          ? `Uploading to team "${activeTeam.name}" via MinIO + Transactional Outbox.`
          : "Select a team workspace first."
      }
      maxWidthClass="max-w-xl"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {/* Dropzone */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragActive(true);
          }}
          onDragLeave={() => setDragActive(false)}
          onDrop={handleDrop}
          onClick={() => fileInputRef.current?.click()}
          className={cn(
            "flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-6 py-7 text-center transition-colors",
            dragActive
              ? "border-indigo-500 bg-indigo-50/70"
              : "border-slate-200 bg-slate-50/70 hover:border-indigo-300 hover:bg-slate-50",
          )}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept=".pdf,.docx,.md,.txt"
            className="hidden"
            onChange={(e) => handleSelectFile(e.target.files?.[0] ?? null)}
          />
          <div className="flex h-10 w-10 items-center justify-center rounded-full bg-indigo-100 text-indigo-600">
            {file ? (
              <FileUp className="h-5 w-5" />
            ) : (
              <UploadCloud className="h-5 w-5" />
            )}
          </div>
          {file ? (
            <div className="mt-2.5">
              <p className="text-sm font-medium text-slate-900">{file.name}</p>
              <p className="text-xs text-slate-500">
                {formatBytes(file.size)} · Click or drag to replace
              </p>
            </div>
          ) : (
            <div className="mt-2.5">
              <p className="text-sm font-medium text-slate-700">
                Drop a file here or{" "}
                <span className="text-indigo-600 underline">browse</span>
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Supports PDF, DOCX, Markdown (.md), and Text (.txt)
              </p>
            </div>
          )}
        </div>

        {/* Title */}
        <div className="space-y-1.5">
          <label
            htmlFor="doc-title"
            className="text-xs font-medium text-slate-700"
          >
            Document Title
          </label>
          <Input
            id="doc-title"
            placeholder="Defaults to filename if omitted"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </div>

        {/* Visibility Selector */}
        <div className="space-y-2">
          <span className="text-xs font-medium text-slate-700">
            Access Visibility
          </span>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => setVisibility("public")}
              className={cn(
                "flex items-start gap-3 rounded-xl border p-3 text-left transition-all",
                visibility === "public"
                  ? "border-indigo-500 bg-indigo-50/70 ring-1 ring-indigo-500"
                  : "border-slate-200 bg-white hover:bg-slate-50",
              )}
            >
              <Globe
                className={cn(
                  "mt-0.5 h-4 w-4 shrink-0",
                  visibility === "public"
                    ? "text-indigo-600"
                    : "text-slate-400",
                )}
              />
              <div>
                <div className="text-xs font-semibold text-slate-900">
                  Public (Team-wide)
                </div>
                <div className="mt-0.5 text-[11px] leading-relaxed text-slate-500">
                  Any member of {activeTeam?.name ?? "this team"} can retrieve
                  and cite this document.
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => setVisibility("private")}
              className={cn(
                "flex items-start gap-3 rounded-xl border p-3 text-left transition-all",
                visibility === "private"
                  ? "border-amber-500 bg-amber-50/60 ring-1 ring-amber-500"
                  : "border-slate-200 bg-white hover:bg-slate-50",
              )}
            >
              <Lock
                className={cn(
                  "mt-0.5 h-4 w-4 shrink-0",
                  visibility === "private"
                    ? "text-amber-600"
                    : "text-slate-400",
                )}
              />
              <div>
                <div className="text-xs font-semibold text-slate-900">
                  Private (Owner + Approved)
                </div>
                <div className="mt-0.5 text-[11px] leading-relaxed text-slate-500">
                  Locked at the OpenFGA Policy Enforcement Point until you
                  approve access.
                </div>
              </div>
            </button>
          </div>
        </div>

        {/* Discoverable toggle when Private */}
        {visibility === "private" ? (
          <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-3.5">
            <div className="flex items-start justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-1.5">
                  {discoverable ? (
                    <Eye className="h-3.5 w-3.5 text-amber-700" />
                  ) : (
                    <EyeOff className="h-3.5 w-3.5 text-slate-500" />
                  )}
                  <label
                    htmlFor="discoverable-switch"
                    className="text-xs font-semibold text-slate-900"
                  >
                    Discoverable when locked
                  </label>
                  <Tooltip content="When enabled, teammates whose query matches this file only see its title and your owner name so they can click Request Access. File text and snippets are NEVER shown or sent to the AI." />
                </div>
                <p className="text-[11px] leading-relaxed text-slate-600">
                  {discoverable
                    ? "Only title & owner name are shown in locked discovery cards — never file content."
                    : "Completely hidden. Unauthorized teammates will never know this document exists."}
                </p>
              </div>
              <Switch
                id="discoverable-switch"
                checked={discoverable}
                onCheckedChange={setDiscoverable}
                aria-label="Discoverable when locked"
              />
            </div>
          </div>
        ) : null}

        {error ? (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
            {error}
          </div>
        ) : null}

        <div className="flex items-center justify-between pt-2">
          <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
            <Sparkles className="h-3.5 w-3.5 text-indigo-500" />
            Indexed into Qdrant Hybrid + Neo4j Graph
          </div>
          <div className="flex gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => handleClose(false)}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={submitting || !file || !activeTeam}>
              {submitting ? "Uploading..." : "Upload Document"}
            </Button>
          </div>
        </div>
      </form>
    </Dialog>
  );
}
