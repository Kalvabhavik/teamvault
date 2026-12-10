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
          <div className="hidden items-center gap-1.5 font-mono text-[10px] font-bold uppercase text-neutral-700 sm:flex">
            <Sparkles className="h-3.5 w-3.5" />
            Qdrant Hybrid + Neo4j Graph
          </div>
          <div className="ml-auto flex items-center gap-2.5">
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
            "flex cursor-pointer flex-col items-center justify-center border-2 border-dashed border-black px-4 py-4 text-center transition-colors sm:px-6 sm:py-6",
            dragActive
              ? "bg-[#70E1FF]/40"
              : "bg-[#FFFDF7] hover:bg-[#FFF9D6]",
          )}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept=".pdf,.docx,.md,.txt"
            className="hidden"
            onChange={(e) => handleSelectFile(e.target.files?.[0] ?? null)}
          />
          <div className="flex h-10 w-10 items-center justify-center border-2 border-black bg-[#FFE500] text-black shadow-[2px_2px_0px_0px_#000]">
            {file ? (
              <FileUp className="h-5 w-5" />
            ) : (
              <UploadCloud className="h-5 w-5" />
            )}
          </div>
          {file ? (
            <div className="mt-2">
              <p className="text-sm font-bold text-black">{file.name}</p>
              <p className="font-mono text-[11px] font-medium text-neutral-700">
                {formatBytes(file.size)} · Click or drag to replace
              </p>
            </div>
          ) : (
            <div className="mt-2">
              <p className="text-sm font-bold text-black">
                Drop a file here or{" "}
                <span className="underline decoration-2">browse</span>
              </p>
              <p className="mt-0.5 font-mono text-[11px] font-medium text-neutral-600">
                Supports PDF, DOCX, Markdown (.md), and Text (.txt)
              </p>
            </div>
          )}
        </div>

        {/* Title */}
        <div className="space-y-1.5">
          <label
            htmlFor="doc-title"
            className="font-mono text-[11px] font-bold uppercase tracking-wider text-black"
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
          <span className="font-mono text-[11px] font-bold uppercase tracking-wider text-black">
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
                "relative flex items-start gap-2.5 border-2 border-black p-3 text-left transition-all",
                visibility === "public"
                  ? "bg-[#7DF9AA] shadow-[3px_3px_0px_0px_#000]"
                  : "bg-white hover:bg-[#FFF9D6]",
              )}
            >
              <Globe className="mt-0.5 h-4 w-4 shrink-0 text-black" />
              <div className="min-w-0 flex-1 pr-5">
                <div className="text-xs font-black uppercase text-black">
                  Public (Team-wide)
                </div>
                <div className="mt-0.5 text-[11px] font-medium leading-relaxed text-neutral-800">
                  Any member of {activeTeam?.name ?? "this team"} can retrieve
                  and cite this document.
                </div>
              </div>
              {visibility === "public" ? (
                <CheckCircle2 className="absolute right-2.5 top-2.5 h-4 w-4 text-black" />
              ) : null}
            </button>

            <button
              type="button"
              role="radio"
              aria-checked={visibility === "private"}
              onClick={() => setVisibility("private")}
              className={cn(
                "relative flex items-start gap-2.5 border-2 border-black p-3 text-left transition-all",
                visibility === "private"
                  ? "bg-[#FFF3CC] shadow-[3px_3px_0px_0px_#000]"
                  : "bg-white hover:bg-[#FFF9D6]",
              )}
            >
              <Lock className="mt-0.5 h-4 w-4 shrink-0 text-black" />
              <div className="min-w-0 flex-1 pr-5">
                <div className="text-xs font-black uppercase text-black">
                  Private (Owner + Approved)
                </div>
                <div className="mt-0.5 text-[11px] font-medium leading-relaxed text-neutral-800">
                  Locked at the OpenFGA Policy Enforcement Point until you
                  approve access.
                </div>
              </div>
              {visibility === "private" ? (
                <CheckCircle2 className="absolute right-2.5 top-2.5 h-4 w-4 text-black" />
              ) : null}
            </button>
          </div>
        </div>

        {/* Discoverable when locked toggle */}
        {visibility === "private" ? (
          <div className="border-2 border-black bg-[#FFF3CC] p-3 shadow-[3px_3px_0px_0px_#000]">
            <div className="flex items-start justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-1.5">
                  {discoverable ? (
                    <Eye className="h-3.5 w-3.5 text-black" />
                  ) : (
                    <EyeOff className="h-3.5 w-3.5 text-neutral-600" />
                  )}
                  <label
                    htmlFor="discoverable-switch"
                    className="text-xs font-black uppercase text-black"
                  >
                    Discoverable when locked
                  </label>
                  <Tooltip content="When enabled, teammates whose query matches this file only see its title and your owner name so they can click Request Access. File text and snippets are NEVER shown or sent to the AI." />
                </div>
                <p className="text-[11px] font-medium leading-relaxed text-neutral-800">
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
          <div className="border-2 border-black bg-[#FF6B6B] px-3 py-2 text-xs font-bold text-black">
            {error}
          </div>
        ) : null}
      </form>
    </Dialog>
  );
}
