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
      <div className="bg-brutal-grid flex min-h-screen items-center justify-center px-4">
        <div className="flex items-center gap-3 border-2 border-black bg-white px-5 py-3.5 shadow-[4px_4px_0px_0px_#000]">
          <div className="h-4 w-4 animate-spin border-2 border-black border-t-transparent" />
          <span className="font-mono text-xs font-bold uppercase tracking-wider text-black">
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
    <div className="flex h-full flex-col bg-[#FFFDF7]">
      {/* Brand Mark (single-line) */}
      <div className="flex h-14 shrink-0 items-center justify-between border-b-2 border-black bg-white px-4">
        <Link
          href="/"
          className="flex min-w-0 items-center gap-2 whitespace-nowrap"
        >
          <div className="flex h-8 w-8 shrink-0 items-center justify-center border-2 border-black bg-[#FFE500] text-black shadow-[2px_2px_0px_0px_#000]">
            <ShieldCheck className="h-4 w-4" />
          </div>
          <span className="text-sm font-black uppercase tracking-tight text-black">
            Team-RAG
          </span>
          <span className="border-2 border-black bg-[#70E1FF] px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase text-black">
            CRAG
          </span>
        </Link>
        <button
          type="button"
          onClick={() => setSidebarOpen(false)}
          className="border-2 border-black bg-white p-1 text-black shadow-[2px_2px_0px_0px_#000] hover:bg-[#FF6B6B] lg:hidden"
          aria-label="Close navigation menu"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Team Switcher + Actions */}
      <div className="relative border-b-2 border-black p-3" ref={menuRef}>
        <div className="mb-2 flex items-center justify-between">
          <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-neutral-600">
            Workspace Team
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setCreateTeamOpen(true)}
              className="inline-flex items-center gap-0.5 border border-black bg-white px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase text-black transition-colors hover:bg-[#FFE500]"
              title="Create new team"
            >
              <Plus className="h-3 w-3" />
              New
            </button>
            {activeTeam && activeTeam.role === "admin" ? (
              <button
                type="button"
                onClick={() => setAddMemberOpen(true)}
                className="inline-flex items-center gap-0.5 border border-black bg-white px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase text-black transition-colors hover:bg-[#70E1FF]"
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
          className="flex w-full items-center justify-between gap-2 border-2 border-black bg-white px-3 py-2 text-left text-xs shadow-[3px_3px_0px_0px_#000] transition-all hover:bg-[#FFF9D6]"
          aria-expanded={teamMenuOpen}
          aria-label="Switch active team"
        >
          <div className="flex min-w-0 items-center gap-2">
            <Building2 className="h-4 w-4 shrink-0 text-black" />
            <span className="truncate font-bold text-black">
              {activeTeam ? activeTeam.name : "Select Team"}
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {activeTeam ? (
              <Badge
                variant={activeTeam.role === "admin" ? "default" : "secondary"}
                className="px-1.5 py-0 text-[9px]"
              >
                {activeTeam.role}
              </Badge>
            ) : null}
            <ChevronDown className="h-3.5 w-3.5 text-black" />
          </div>
        </button>

        {teamMenuOpen ? (
          <div className="absolute left-3 right-3 z-40 mt-2 border-2 border-black bg-white p-1.5 shadow-[5px_5px_0px_0px_#000]">
            <div className="px-2 py-1 font-mono text-[10px] font-bold uppercase tracking-wider text-neutral-500">
              Your Teams ({teams.length})
            </div>
            <div className="max-h-52 overflow-y-auto">
              {teams.length === 0 ? (
                <div className="px-2 py-3 text-xs font-medium text-neutral-600">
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
                        "flex w-full items-center justify-between border-2 px-2.5 py-2 text-left text-xs transition-colors",
                        selected
                          ? "border-black bg-[#70E1FF] font-bold text-black"
                          : "border-transparent text-black hover:border-black hover:bg-[#FFF9D6]",
                      )}
                    >
                      <div className="min-w-0 pr-2">
                        <div className="truncate font-bold">{team.name}</div>
                        <div className="truncate font-mono text-[10px] text-neutral-700">
                          @{team.slug}
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <Badge
                          variant={
                            team.role === "admin" ? "default" : "outline"
                          }
                          className="px-1.5 py-0 text-[9px]"
                        >
                          {team.role}
                        </Badge>
                        {selected ? <Check className="h-3.5 w-3.5" /> : null}
                      </div>
                    </button>
                  );
                })
              )}
            </div>
            <div className="my-1.5 border-t-2 border-black" />
            <button
              type="button"
              onClick={() => {
                setTeamMenuOpen(false);
                setCreateTeamOpen(true);
              }}
              className="flex w-full items-center gap-2 px-2.5 py-2 text-xs font-bold text-black hover:bg-[#FFE500]"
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
                className="flex w-full items-center gap-2 px-2.5 py-2 text-xs font-bold text-black hover:bg-[#70E1FF]"
              >
                <UserPlus className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">
                  Add Member to {activeTeam.name}
                </span>
              </button>
            ) : null}
          </div>
        ) : null}
      </div>

      {/* Prominent Upload CTA */}
      <div className="px-3 pt-3.5">
        <Button
          onClick={triggerUpload}
          disabled={!activeTeam}
          className="h-10 w-full justify-center gap-2 text-xs"
        >
          <Plus className="h-4 w-4" />
          Upload Document
        </Button>
      </div>

      {/* Primary Navigation */}
      <nav
        aria-label="Primary navigation"
        className="flex-1 space-y-1.5 overflow-y-auto px-3 py-4"
      >
        <div className="mb-1.5 px-1 font-mono text-[10px] font-bold uppercase tracking-wider text-neutral-500">
          Navigation
        </div>
        {navItems.map((item) => {
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              className={cn(
                "flex items-center justify-between whitespace-nowrap border-2 px-3 py-2.5 text-xs font-bold uppercase tracking-wide transition-all",
                item.active
                  ? "border-black bg-[#70E1FF] text-black shadow-[3px_3px_0px_0px_#000]"
                  : "border-transparent text-neutral-800 hover:border-black hover:bg-white hover:shadow-[2px_2px_0px_0px_#000]",
              )}
            >
              <span className="flex items-center gap-2.5">
                <Icon className="h-4 w-4 shrink-0" />
                <span>{item.label}</span>
              </span>
              {item.badge && item.badge > 0 ? (
                <span className="inline-flex h-5 min-w-[20px] items-center justify-center border-2 border-black bg-[#FF6B6B] px-1.5 font-mono text-[10px] font-bold text-black">
                  {item.badge > 99 ? "99+" : item.badge}
                </span>
              ) : null}
            </Link>
          );
        })}
      </nav>

      {/* Bottom Live Status & User Profile */}
      <div className="shrink-0 space-y-2.5 border-t-2 border-black bg-white p-3">
        <div
          className="flex items-center justify-between border-2 border-black bg-[#FFFDF7] px-2.5 py-1.5 font-mono text-[10px] font-bold uppercase text-black"
          title={
            sseConnected
              ? "Connected to real-time SSE notifications"
              : "Reconnecting to live notification stream"
          }
        >
          <span className="flex items-center gap-2">
            <span
              className={cn(
                "h-2.5 w-2.5 border border-black",
                sseConnected ? "bg-[#7DF9AA]" : "bg-[#FFBE3B]",
              )}
            />
            {sseConnected ? "Live SSE" : "Syncing SSE"}
          </span>
          <span className="bg-black px-1.5 py-0.5 text-[9px] text-[#FFE500]">
            PEP ON
          </span>
        </div>

        <div className="flex items-center justify-between gap-2 border-2 border-black bg-[#FFFDF7] p-2 shadow-[2px_2px_0px_0px_#000]">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center border-2 border-black bg-[#FFE500] font-mono text-xs font-black text-black">
              {getInitials(user.display_name)}
            </div>
            <div className="min-w-0">
              <div className="truncate text-xs font-bold text-black">
                {user.display_name}
              </div>
              <div className="truncate font-mono text-[10px] text-neutral-600">
                {user.email}
              </div>
            </div>
          </div>
          <Button
            variant="outline"
            size="icon"
            onClick={() => {
              logout();
              router.push("/login");
            }}
            title="Sign out"
            aria-label="Sign out"
            className="h-8 w-8 shrink-0 shadow-[2px_2px_0px_0px_#000] hover:bg-[#FF6B6B]"
          >
            <LogOut className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="bg-brutal-grid flex min-h-screen">
      {/* Desktop Fixed Sidebar (260px) */}
      <aside className="hidden lg:fixed lg:inset-y-0 lg:left-0 lg:z-30 lg:block lg:w-[260px] lg:border-r-2 lg:border-black lg:bg-[#FFFDF7]">
        {sidebarContent}
      </aside>

      {/* Mobile Slide-Over Sidebar */}
      {sidebarOpen ? (
        <div className="fixed inset-0 z-[60] flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/55"
            onClick={() => setSidebarOpen(false)}
          />
          <aside className="relative z-10 h-full w-[260px] max-w-[85vw] border-r-2 border-black bg-[#FFFDF7] shadow-[6px_0px_0px_0px_#000]">
            {sidebarContent}
          </aside>
        </div>
      ) : null}

      {/* Main Content Column */}
      <div className="flex min-w-0 flex-1 flex-col lg:pl-[260px]">
        {/* Slim Contextual Top Bar */}
        <header className="sticky top-0 z-20 flex h-14 shrink-0 items-center justify-between gap-3 border-b-2 border-black bg-[#FFFDF7] px-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center border-2 border-black bg-white text-black shadow-[2px_2px_0px_0px_#000] hover:bg-[#FFE500] lg:hidden"
              aria-label="Open navigation menu"
            >
              <Menu className="h-4 w-4" />
            </button>

            <h2 className="truncate text-sm font-black uppercase tracking-tight text-black">
              {pageTitle}
            </h2>

            {activeTeam ? (
              <span className="hidden items-center gap-1.5 border-2 border-black bg-white px-2 py-0.5 font-mono text-[11px] font-bold text-black sm:inline-flex">
                <Building2 className="h-3 w-3 shrink-0" />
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
              className={cn(
                "hidden items-center gap-1.5 border-2 border-black px-2.5 py-1 font-mono text-[10px] font-bold uppercase text-black sm:inline-flex",
                sseConnected ? "bg-[#7DF9AA]" : "bg-[#FFBE3B]",
              )}
              title={
                sseConnected
                  ? "Connected to real-time SSE notifications"
                  : "Reconnecting to live notification stream"
              }
            >
              <span className="h-2 w-2 border border-black bg-black" />
              <span>{sseConnected ? "Live" : "Syncing"}</span>
            </div>

            <Link
              href="/requests"
              className="relative inline-flex h-9 w-9 items-center justify-center border-2 border-black bg-white text-black shadow-[2px_2px_0px_0px_#000] transition-all hover:bg-[#FFE500]"
              aria-label={`Approvals Inbox (${pendingInboxCount} pending)`}
              title="Approvals Inbox"
            >
              <Bell className="h-4 w-4" />
              {pendingInboxCount > 0 ? (
                <span className="absolute -right-1.5 -top-1.5 inline-flex h-4 min-w-[18px] items-center justify-center border-2 border-black bg-[#FF6B6B] px-1 font-mono text-[9px] font-bold text-black">
                  {pendingInboxCount > 99 ? "99+" : pendingInboxCount}
                </span>
              ) : null}
            </Link>
          </div>
        </header>

        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6">
          {teams.length === 0 ? (
            <div className="mx-auto mt-10 max-w-lg border-2 border-black bg-white p-8 text-center shadow-[6px_6px_0px_0px_#000]">
              <div className="mx-auto flex h-12 w-12 items-center justify-center border-2 border-black bg-[#FFE500] text-black shadow-[3px_3px_0px_0px_#000]">
                <Users className="h-6 w-6" />
              </div>
              <h2 className="mt-5 text-lg font-black uppercase tracking-tight text-black">
                Create your first team workspace
              </h2>
              <p className="mt-2 text-sm text-neutral-700">
                Documents and Q&amp;A permissions are scoped per team. Create a
                team to upload files, invite members, and ask grounded
                questions.
              </p>
              <Button
                className="mt-6"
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
