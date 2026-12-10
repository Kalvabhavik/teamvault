"use client";

import * as React from "react";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useWorkspace } from "@/contexts/workspace-context";
import { ApiClientError } from "@/lib/api";
import { slugifyTeamName } from "@/lib/utils";
import type { TeamRole } from "@/types/api";

interface CreateTeamModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function CreateTeamModal({ open, onOpenChange }: CreateTeamModalProps) {
  const { createTeam } = useWorkspace();
  const [name, setName] = React.useState("");
  const [slug, setSlug] = React.useState("");
  const [slugEdited, setSlugEdited] = React.useState(false);
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!slugEdited) {
      setSlug(slugifyTeamName(name));
    }
  }, [name, slugEdited]);

  const handleClose = (nextOpen: boolean) => {
    if (!nextOpen) {
      setName("");
      setSlug("");
      setSlugEdited(false);
      setError(null);
    }
    onOpenChange(nextOpen);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (name.trim().length < 2) {
      setError("Team name must be at least 2 characters.");
      return;
    }
    setSubmitting(true);
    try {
      await createTeam({
        name: name.trim(),
        slug: slug.trim() || undefined,
      });
      handleClose(false);
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : "Unable to create team. Please try again.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={handleClose}
      title="Create a new team workspace"
      description="Each team isolates documents, knowledge graph entities, and OpenFGA permissions."
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="space-y-1.5">
          <label
            htmlFor="team-name"
            className="font-mono text-[11px] font-bold uppercase tracking-wider text-black"
          >
            Team Name
          </label>
          <Input
            id="team-name"
            placeholder="e.g. CS-301 Distributed Systems"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
          />
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="team-slug"
            className="font-mono text-[11px] font-bold uppercase tracking-wider text-black"
          >
            URL Slug (optional)
          </label>
          <Input
            id="team-slug"
            placeholder="cs-301-distributed-systems"
            value={slug}
            onChange={(e) => {
              setSlugEdited(true);
              setSlug(e.target.value.toLowerCase());
            }}
          />
          <p className="font-mono text-[11px] text-neutral-600">
            Lowercase letters, numbers, and hyphens only.
          </p>
        </div>

        {error ? (
          <div className="border-2 border-black bg-[#FF6B6B] px-3 py-2 text-xs font-bold text-black">
            {error}
          </div>
        ) : null}

        <div className="flex justify-end gap-2.5 pt-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => handleClose(false)}
          >
            Cancel
          </Button>
          <Button type="submit" disabled={submitting}>
            {submitting ? "Creating..." : "Create Team"}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

interface AddMemberModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function AddMemberModal({ open, onOpenChange }: AddMemberModalProps) {
  const { activeTeam, addTeamMember } = useWorkspace();
  const [email, setEmail] = React.useState("");
  const [role, setRole] = React.useState<TeamRole>("member");
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const handleClose = (nextOpen: boolean) => {
    if (!nextOpen) {
      setEmail("");
      setRole("member");
      setError(null);
    }
    onOpenChange(nextOpen);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTeam) return;
    setError(null);
    setSubmitting(true);
    try {
      await addTeamMember(activeTeam.id, {
        email: email.trim(),
        role,
      });
      handleClose(false);
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : "Unable to add member. Ensure the user has registered first.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={handleClose}
      title={`Add member to ${activeTeam?.name ?? "team"}`}
      description="Admins can invite registered users and grant member or admin access in OpenFGA."
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="space-y-1.5">
          <label
            htmlFor="member-email"
            className="font-mono text-[11px] font-bold uppercase tracking-wider text-black"
          >
            User Email
          </label>
          <Input
            id="member-email"
            type="email"
            placeholder="teammate@college.edu"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
        </div>

        <div className="space-y-1.5">
          <span className="font-mono text-[11px] font-bold uppercase tracking-wider text-black">
            Role
          </span>
          <div className="grid grid-cols-2 gap-2.5">
            {(["member", "admin"] as const).map((option) => (
              <button
                key={option}
                type="button"
                onClick={() => setRole(option)}
                className={`border-2 border-black px-3 py-2.5 text-left transition-all ${
                  role === option
                    ? "bg-[#FFE500] text-black shadow-[3px_3px_0px_0px_#000]"
                    : "bg-white text-black hover:bg-[#FFF9D6]"
                }`}
              >
                <div className="text-xs font-black uppercase">{option}</div>
                <div className="mt-0.5 text-[11px] font-medium text-neutral-800">
                  {option === "admin"
                    ? "Can add members & manage team"
                    : "Can upload & query team docs"}
                </div>
              </button>
            ))}
          </div>
        </div>

        {error ? (
          <div className="border-2 border-black bg-[#FF6B6B] px-3 py-2 text-xs font-bold text-black">
            {error}
          </div>
        ) : null}

        <div className="flex justify-end gap-2.5 pt-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => handleClose(false)}
          >
            Cancel
          </Button>
          <Button type="submit" disabled={submitting || !activeTeam}>
            {submitting ? "Adding..." : "Add Member"}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
