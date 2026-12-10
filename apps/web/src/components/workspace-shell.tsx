"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Bell,
  Building2,
  Check,
  ChevronDown,
  FileText,
  Inbox,
  LogOut,
  Menu,
  MessageSquareText,
  Plus,
  ShieldCheck,
  Upload,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { useWorkspace } from "@/contexts/workspace-context";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { AddMemberModal, CreateTeamModal } from "@/components/team-modals";
import { UploadDocumentModal } from "@/components/upload-document-modal";
import { cn } from "@/lib/utils";

interface WorkspaceShellProps {
  children: React.ReactNode;
  headerAction?: React.ReactNode;
  onUploadClick?: () => void;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "U";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function WorkspaceShell({
  children,
  headerAction,
  onUploadClick,
}: WorkspaceShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const {
    user,
    isHydrating,
    teams,
    activeTeam,
    setActiveTeamId,
    pendingInboxCount,
    sseConnected,
    logout,
  } = useWorkspace();

  const [sidebarOpen, setSidebarOpen] = React.useState(false);
  const [teamMenuOpen, setTeamMenuOpen] = React.useState(false);
  const [createTeamOpen, setCreateTeamOpen] = React.useState(false);
  const [addMemberOpen, setAddMemberOpen] = React.useState(false);
  const [internalUploadOpen, setInternalUploadOpen] = React.useState(false);
  const menuRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    if (!isHydrating && !user) {
      router.replace("/login");
    }
  }, [isHydrating, user, router]);

  React.useEffect(() => {
    setSidebarOpen(false);
  }, [pathname]);

  React.useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setTeamMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  React.useEffect(() => {
    if (!sidebarOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSidebarOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [sidebarOpen]);

  if (isHydrating || !user) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
        <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white px-5 py-3.5 shadow-sm">
          <div className="h-4 w-4 animate-spin rounded-full border-2 border-indigo-600 border-t-transparent" />
          <span className="text-sm font-medium text-slate-600">
            Loading Team-RAG workspace...
          </span>
        </div>
      </div>
    );
  }

  const navItems = [
    {
      href: "/",
      label: "Q&A Chat",
      icon: MessageSquareText,
      active: pathname === "/" || pathname === "/chat",
    },
    {
      href: "/documents",
      label: "Documents",
      icon: FileText,
      active: pathname.startsWith("/documents"),
    },
    {
      href: "/requests",
      label: "Approvals Inbox",
      icon: Inbox,
      active: pathname.startsWith("/requests"),
      badge: pendingInboxCount,
    },
  ];

  const pageTitle = pathname.startsWith("/documents")
    ? "Document Library"
    : pathname.startsWith("/requests")
      ? "Approvals Inbox"
      : "Q&A Workspace";

  const triggerUpload = () => {
    setSidebarOpen(false);
    if (onUploadClick) {
      onUploadClick();
    } else {
      setInternalUploadOpen(true);
    }
  };

  const sidebarContent = (
    <div className="flex h-full flex-col bg-white">
      {/* Brand Mark (single-line) */}
      <div className="flex h-14 shrink-0 items-center justify-between border-b border-slate-100 px-4">
        <Link
          href="/"
          className="flex min-w-0 items-center gap-2.5 whitespace-nowrap"
        >
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-indigo-600 text-white shadow-sm">
            <ShieldCheck className="h-4 w-4" />
          </div>
          <span className="text-sm font-bold tracking-tight text-slate-900">
            Team-RAG
          </span>
          <span className="rounded-md bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700">
            CRAG + Graph
          </span>
        </Link>
        <button
          type="button"
          onClick={() => setSidebarOpen(false)}
          className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 lg:hidden"
          aria-label="Close navigation menu"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Team Switcher + Actions */}
      <div className="relative border-b border-slate-100 p-3" ref={menuRef}>
        <div className="mb-1.5 flex items-center justify-between px-1">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            Workspace Team
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setCreateTeamOpen(true)}
              className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] font-semibold text-indigo-600 hover:bg-indigo-50"
              title="Create new team"
            >
              <Plus className="h-3 w-3" />
              New
            </button>
            {activeTeam && activeTeam.role === "admin" ? (
              <button
                type="button"
                onClick={() => setAddMemberOpen(true)}
                className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 hover:bg-slate-100"
                title={`Invite member to ${activeTeam.name}`}
              >
                <UserPlus className="h-3 w-3" />
                Invite
              </button>
            ) : null}
          </div>
        </div>

        <button
          type="button"
          onClick={() => setTeamMenuOpen((v) => !v)}
          className="flex w-full items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-left text-xs transition-colors hover:border-slate-300 hover:bg-slate-100/70"
          aria-expanded={teamMenuOpen}
          aria-label="Switch active team"
        >
          <div className="flex min-w-0 items-center gap-2">
            <Building2 className="h-4 w-4 shrink-0 text-indigo-600" />
            <span className="truncate font-semibold text-slate-900">
              {activeTeam ? activeTeam.name : "Select Team"}
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {activeTeam ? (
              <Badge
                variant={activeTeam.role === "admin" ? "default" : "secondary"}
                className="px-1.5 py-0 text-[10px]"
              >
                {activeTeam.role}
              </Badge>
            ) : null}
            <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
          </div>
        </button>

        {teamMenuOpen ? (
          <div className="absolute left-3 right-3 z-40 mt-1.5 rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl">
            <div className="px-2.5 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Your Teams ({teams.length})
            </div>
            <div className="max-h-52 overflow-y-auto">
              {teams.length === 0 ? (
                <div className="px-2.5 py-3 text-xs text-slate-500">
                  No teams yet. Create one below.
                </div>
              ) : (
                teams.map((team) => {
                  const selected = activeTeam?.id === team.id;
                  return (
                    <button
                      key={team.id}
                      type="button"
                      onClick={() => {
                        setActiveTeamId(team.id);
                        setTeamMenuOpen(false);
                      }}
                      className={cn(
                        "flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs transition-colors",
                        selected
                          ? "bg-indigo-50 text-indigo-950"
                          : "text-slate-700 hover:bg-slate-50",
                      )}
                    >
                      <div className="min-w-0 pr-2">
                        <div className="truncate font-medium">{team.name}</div>
                        <div className="truncate text-[10px] text-slate-400">
                          @{team.slug}
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <Badge
                          variant={
                            team.role === "admin" ? "default" : "secondary"
                          }
                          className="px-1.5 py-0 text-[10px]"
                        >
                          {team.role}
                        </Badge>
                        {selected ? (
                          <Check className="h-3.5 w-3.5 text-indigo-600" />
                        ) : null}
                      </div>
                    </button>
                  );
                })
              )}
            </div>
            <div className="my-1 border-t border-slate-100" />
            <button
              type="button"
              onClick={() => {
                setTeamMenuOpen(false);
                setCreateTeamOpen(true);
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-indigo-600 hover:bg-indigo-50"
            >
              <Plus className="h-3.5 w-3.5" />
              Create New Team
            </button>
            {activeTeam && activeTeam.role === "admin" ? (
              <button
                type="button"
                onClick={() => {
                  setTeamMenuOpen(false);
                  setAddMemberOpen(true);
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <UserPlus className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                <span className="truncate">
                  Add Member to {activeTeam.name}
                </span>
              </button>
            ) : null}
          </div>
        ) : null}
      </div>

      {/* Prominent Upload CTA */}
      <div className="px-3 pt-3">
        <Button
          onClick={triggerUpload}
          disabled={!activeTeam}
          className="h-10 w-full justify-center gap-2 rounded-xl text-xs font-semibold shadow-sm"
        >
          <Plus className="h-4 w-4" />
          Upload Document
        </Button>
      </div>

      {/* Primary Navigation */}
      <nav
        aria-label="Primary navigation"
        className="flex-1 space-y-1 overflow-y-auto px-3 py-3"
      >
        <div className="mb-1.5 px-2.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
          Navigation
        </div>
        {navItems.map((item) => {
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              className={cn(
                "flex items-center justify-between whitespace-nowrap rounded-xl px-3 py-2.5 text-[13px] font-medium transition-colors",
                item.active
                  ? "bg-indigo-50 text-indigo-700 shadow-sm ring-1 ring-indigo-100"
                  : "text-slate-600 hover:bg-slate-100/80 hover:text-slate-900",
              )}
            >
              <span className="flex items-center gap-2.5">
                <Icon
                  className={cn(
                    "h-4 w-4 shrink-0",
                    item.active ? "text-indigo-600" : "text-slate-400",
                  )}
                />
                <span>{item.label}</span>
              </span>
              {item.badge && item.badge > 0 ? (
                <span className="inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-rose-600 px-1.5 text-[10px] font-bold text-white">
                  {item.badge > 99 ? "99+" : item.badge}
                </span>
              ) : null}
            </Link>
          );
        })}
      </nav>

      {/* Bottom Live Status & User Profile */}
      <div className="shrink-0 space-y-2.5 border-t border-slate-100 p-3">
        <div
          className="flex items-center justify-between rounded-lg bg-slate-50 px-2.5 py-1.5 text-[11px] text-slate-500"
          title={
            sseConnected
              ? "Connected to real-time SSE notifications"
              : "Reconnecting to live notification stream"
          }
        >
          <span className="flex items-center gap-2">
            <span
              className={cn(
                "h-2 w-2 rounded-full",
                sseConnected ? "bg-emerald-500" : "bg-amber-400",
              )}
            />
            {sseConnected ? "Live SSE stream" : "Syncing SSE..."}
          </span>
          <span className="font-mono text-[10px] text-slate-400">PEP ON</span>
        </div>

        <div className="flex items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-slate-50/50 p-2">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-indigo-100 text-xs font-bold text-indigo-700">
              {getInitials(user.display_name)}
            </div>
            <div className="min-w-0">
              <div className="truncate text-xs font-semibold text-slate-900">
                {user.display_name}
              </div>
              <div className="truncate text-[10px] text-slate-500">
                {user.email}
              </div>
            </div>
          </div>
          <Button
            variant="ghost"
            size="icon"
            onClick={() => {
              logout();
              router.push("/login");
            }}
            title="Sign out"
            aria-label="Sign out"
            className="h-8 w-8 shrink-0 text-slate-500 hover:bg-slate-200/70 hover:text-slate-900"
          >
            <LogOut className="h-4 w-4" />
          </Button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-slate-50">
      {/* Desktop Fixed Sidebar (260px) */}
      <aside className="hidden lg:fixed lg:inset-y-0 lg:left-0 lg:z-30 lg:block lg:w-[260px] lg:border-r lg:border-slate-200 lg:bg-white">
        {sidebarContent}
      </aside>

      {/* Mobile Slide-Over Sidebar */}
      {sidebarOpen ? (
        <div className="fixed inset-0 z-[60] flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-950/40 backdrop-blur-[1px]"
            onClick={() => setSidebarOpen(false)}
          />
          <aside className="relative z-10 h-full w-[260px] max-w-[85vw] border-r border-slate-200 bg-white shadow-2xl">
            {sidebarContent}
          </aside>
        </div>
      ) : null}

      {/* Main Content Column */}
      <div className="flex min-w-0 flex-1 flex-col lg:pl-[260px]">
        {/* Slim Contextual Top Bar */}
        <header className="sticky top-0 z-20 flex h-14 shrink-0 items-center justify-between gap-3 border-b border-slate-200/80 bg-white/90 px-4 backdrop-blur-md sm:px-6">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 lg:hidden"
              aria-label="Open navigation menu"
            >
              <Menu className="h-4 w-4" />
            </button>

            <h2 className="truncate text-sm font-semibold text-slate-900">
              {pageTitle}
            </h2>

            {activeTeam ? (
              <span className="hidden items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-600 sm:inline-flex">
                <Building2 className="h-3 w-3 text-indigo-600" />
                <span className="max-w-[180px] truncate">{activeTeam.name}</span>
              </span>
            ) : null}
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {headerAction ? (
              <div className="flex items-center gap-2">{headerAction}</div>
            ) : (
              <Button
                size="sm"
                variant="outline"
                onClick={triggerUpload}
                disabled={!activeTeam}
                className="lg:hidden"
              >
                <Upload className="h-3.5 w-3.5" />
                <span>Upload</span>
              </Button>
            )}

            <div
              className="hidden items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] text-slate-600 sm:inline-flex"
              title={
                sseConnected
                  ? "Connected to real-time SSE notifications"
                  : "Reconnecting to live notification stream"
              }
            >
              <span
                className={cn(
                  "h-2 w-2 rounded-full",
                  sseConnected ? "bg-emerald-500" : "bg-amber-400",
                )}
              />
              <span>{sseConnected ? "Live" : "Syncing"}</span>
            </div>

            <Link
              href="/requests"
              className="relative inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900"
              aria-label={`Approvals Inbox (${pendingInboxCount} pending)`}
              title="Approvals Inbox"
            >
              <Bell className="h-4 w-4" />
              {pendingInboxCount > 0 ? (
                <span className="absolute -right-1 -top-1 inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-bold text-white shadow-sm">
                  {pendingInboxCount > 99 ? "99+" : pendingInboxCount}
                </span>
              ) : null}
            </Link>
          </div>
        </header>

        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6">
          {teams.length === 0 ? (
            <div className="mx-auto mt-10 max-w-lg rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center shadow-sm">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
                <Users className="h-6 w-6" />
              </div>
              <h2 className="mt-4 text-lg font-semibold text-slate-900">
                Create your first team workspace
              </h2>
              <p className="mt-1.5 text-sm text-slate-500">
                Documents and Q&amp;A permissions are scoped per team. Create a
                team to upload files, invite members, and ask grounded
                questions.
              </p>
              <Button
                className="mt-5"
                onClick={() => setCreateTeamOpen(true)}
              >
                <Plus className="h-4 w-4" />
                Create Team
              </Button>
            </div>
          ) : (
            children
          )}
        </main>
      </div>

      <CreateTeamModal
        open={createTeamOpen}
        onOpenChange={setCreateTeamOpen}
      />
      <AddMemberModal open={addMemberOpen} onOpenChange={setAddMemberOpen} />
      {!onUploadClick ? (
        <UploadDocumentModal
          open={internalUploadOpen}
          onOpenChange={setInternalUploadOpen}
        />
      ) : null}
    </div>
  );
}
