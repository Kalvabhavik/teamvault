"use client";

import * as React from "react";
import {
  CheckCircle2,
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
      setError(
        "Unsupported format. Please select a PDF, DOCX, MD, or TXT file.",
      );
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
      footer={
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="hidden items-center gap-1.5 text-[11px] text-[#71717A] sm:flex">
            <Sparkles className="h-3.5 w-3.5 text-[#E85D3F]" />
            Indexed into Qdrant Hybrid + Neo4j Graph
          </div>
          <div className="ml-auto flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => handleClose(false)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              form="upload-document-form"
              disabled={submitting || !file || !activeTeam}
            >
              {submitting ? "Uploading..." : "Upload Document"}
            </Button>
          </div>
        </div>
      }
    >
      <form
        id="upload-document-form"
        onSubmit={handleSubmit}
        className="space-y-3 sm:space-y-4"
      >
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
            "flex cursor-pointer flex-col items-center justify-center rounded-[20px] border-2 border-dashed px-4 py-4 text-center transition-colors sm:px-6 sm:py-6",
            dragActive
              ? "border-[#E85D3F] bg-[#E85D3F]/10"
              : "border-black/15 bg-white hover:border-[#E85D3F]/50",
          )}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept=".pdf,.docx,.md,.txt"
            className="hidden"
            onChange={(e) => handleSelectFile(e.target.files?.[0] ?? null)}
          />
          <div className="flex h-10 w-10 items-center justify-center rounded-full bg-gradient-to-br from-[#F26B48] to-[#D94E2E] text-white shadow-[0_6px_14px_-4px_rgba(232,93,63,0.5)]">
            {file ? (
              <FileUp className="h-5 w-5" />
            ) : (
              <UploadCloud className="h-5 w-5" />
            )}
          </div>
          {file ? (
            <div className="mt-2">
              <p className="text-sm font-semibold text-[#141415]">
                {file.name}
              </p>
              <p className="text-xs text-[#71717A]">
                {formatBytes(file.size)} · Click or drag to replace
              </p>
            </div>
          ) : (
            <div className="mt-2">
              <p className="text-sm font-medium text-[#141415]">
                Drop a file here or{" "}
                <span className="font-semibold text-[#E85D3F] underline">
                  browse
                </span>
              </p>
              <p className="mt-0.5 text-xs text-[#71717A]">
                Supports PDF, DOCX, Markdown (.md), and Text (.txt)
              </p>
            </div>
          )}
        </div>

        {/* Title */}
        <div className="space-y-1.5">
          <label
            htmlFor="doc-title"
            className="text-xs font-semibold text-[#3F3F46]"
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

        {/* Visual Public vs Private Radio Cards */}
        <div className="space-y-2">
          <span className="text-xs font-semibold text-[#3F3F46]">
            Access Visibility
          </span>
          <div
            role="radiogroup"
            aria-label="Document visibility"
            className="grid grid-cols-1 gap-2.5 sm:grid-cols-2"
          >
            <button
              type="button"
              role="radio"
              aria-checked={visibility === "public"}
              onClick={() => setVisibility("public")}
              className={cn(
                "relative flex items-start gap-2.5 rounded-[18px] p-3.5 text-left transition-all",
                visibility === "public"
                  ? "bg-white ring-2 ring-[#E85D3F] shadow-sm"
                  : "bg-white/70 hover:bg-white",
              )}
            >
              <Globe
                className={cn(
                  "mt-0.5 h-4 w-4 shrink-0",
                  visibility === "public"
                    ? "text-[#E85D3F]"
                    : "text-[#71717A]",
                )}
              />
              <div className="min-w-0 flex-1 pr-5">
                <div className="text-xs font-semibold text-[#141415]">
                  Public (Team-wide)
                </div>
                <div className="mt-0.5 text-[11px] leading-relaxed text-[#71717A]">
                  Any member of {activeTeam?.name ?? "this team"} can retrieve
                  and cite this document.
                </div>
              </div>
              {visibility === "public" ? (
                <CheckCircle2 className="absolute right-3 top-3 h-4 w-4 text-[#E85D3F]" />
              ) : null}
            </button>

            <button
              type="button"
              role="radio"
              aria-checked={visibility === "private"}
              onClick={() => setVisibility("private")}
              className={cn(
                "relative flex items-start gap-2.5 rounded-[18px] p-3.5 text-left transition-all",
                visibility === "private"
                  ? "bg-white ring-2 ring-[#E85D3F] shadow-sm"
                  : "bg-white/70 hover:bg-white",
              )}
            >
              <Lock
                className={cn(
                  "mt-0.5 h-4 w-4 shrink-0",
                  visibility === "private"
                    ? "text-[#E85D3F]"
                    : "text-[#71717A]",
                )}
              />
              <div className="min-w-0 flex-1 pr-5">
                <div className="text-xs font-semibold text-[#141415]">
                  Private (Owner + Approved)
                </div>
                <div className="mt-0.5 text-[11px] leading-relaxed text-[#71717A]">
                  Locked at the OpenFGA Policy Enforcement Point until you
                  approve access.
                </div>
              </div>
              {visibility === "private" ? (
                <CheckCircle2 className="absolute right-3 top-3 h-4 w-4 text-[#E85D3F]" />
              ) : null}
            </button>
          </div>
        </div>

        {/* Discoverable when locked toggle */}
        {visibility === "private" ? (
          <div className="rounded-[18px] bg-[#E85D3F]/[0.08] p-3.5 ring-1 ring-[#E85D3F]/20">
            <div className="flex items-start justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-1.5">
                  {discoverable ? (
                    <Eye className="h-3.5 w-3.5 text-[#E85D3F]" />
                  ) : (
                    <EyeOff className="h-3.5 w-3.5 text-[#71717A]" />
                  )}
                  <label
                    htmlFor="discoverable-switch"
                    className="text-xs font-semibold text-[#141415]"
                  >
                    Discoverable when locked
                  </label>
                  <Tooltip content="When enabled, teammates whose query matches this file only see its title and your owner name so they can click Request Access. File text and snippets are NEVER shown or sent to the AI." />
                </div>
                <p className="text-[11px] leading-relaxed text-[#52525B]">
                  {discoverable
                    ? "Teammates see only the document title and owner name in locked Q&A cards so they can request access — never file content."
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
          <div className="rounded-2xl bg-rose-500/12 px-3.5 py-2.5 text-xs font-medium text-rose-800">
            {error}
          </div>
        ) : null}
      </form>
    </Dialog>
  );
}
