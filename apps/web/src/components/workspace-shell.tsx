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
  LayoutDashboard,
  LogOut,
  Menu,
  Palette,
  Plug,
  Plus,
  ShieldCheck,
  Sparkles,
  Upload,
  UserPlus,
  Users,
  X,
  Zap,
} from "lucide-react";
import { useWorkspace } from "@/contexts/workspace-context";
import { Button } from "@/components/ui/button";
import { AppearanceModal } from "@/components/appearance-modal";
import { McpConnectModal } from "@/components/mcp-connect-modal";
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
  const [appearanceOpen, setAppearanceOpen] = React.useState(false);
  const [mcpOpen, setMcpOpen] = React.useState(false);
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
      <div className="bg-stone-canvas flex min-h-screen items-center justify-center px-4">
        <div className="flex items-center gap-3 rounded-full border border-white/70 bg-white/95 px-5 py-3 shadow-[0_16px_40px_-10px_rgba(0,0,0,0.2)]">
          <div className="h-4 w-4 animate-spin rounded-full border-2 border-[#E85D3F] border-t-transparent" />
          <span className="text-sm font-medium text-[#141415]">
            Loading TeamVault workspace...
          </span>
        </div>
      </div>
    );
  }

  const navItems = [
    {
      href: "/",
      label: "Dashboard",
      icon: LayoutDashboard,
      active: pathname === "/",
    },
    {
      href: "/chat",
      label: "AI Chatbot",
      icon: Sparkles,
      active: pathname.startsWith("/chat"),
    },
    {
      href: "/documents",
      label: "Documents",
      icon: FileText,
      active: pathname.startsWith("/documents"),
    },
    {
      href: "/requests",
      label: "Approvals",
      icon: Inbox,
      active: pathname.startsWith("/requests"),
      badge: pendingInboxCount,
    },
  ];

  const triggerUpload = () => {
    setSidebarOpen(false);
    if (onUploadClick) {
      onUploadClick();
    } else {
      setInternalUploadOpen(true);
    }
  };

  const sidebarContent = (
    <div className="flex h-full flex-col justify-between gap-4">
      <div className="space-y-5">
        {/* Compact Brand + Team Switcher */}
        <div className="space-y-3">
          <div className="flex items-center justify-between px-1">
            <Link
              href="/"
              className="flex min-w-0 items-center gap-2 whitespace-nowrap"
            >
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#F26B48] to-[#D94E2E] text-white shadow-[0_6px_14px_-3px_rgba(232,93,63,0.6)]">
                <ShieldCheck className="h-3.5 w-3.5" />
              </span>
              <span className="text-sm font-semibold tracking-tight text-white">
                TeamVault
              </span>
            </Link>
            <button
              type="button"
              onClick={() => setSidebarOpen(false)}
              className="rounded-full bg-white/10 p-1.5 text-white/80 hover:bg-white/20 lg:hidden"
              aria-label="Close navigation menu"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* Translucent Team Switcher Pill */}
          <div className="relative" ref={menuRef}>
            <button
              type="button"
              onClick={() => setTeamMenuOpen((v) => !v)}
              className="flex w-full items-center justify-between gap-2 rounded-[16px] border border-white/15 bg-white/10 px-3 py-2 text-left text-xs text-white transition-colors hover:bg-white/15"
              aria-expanded={teamMenuOpen}
              aria-label="Switch active team"
            >
              <div className="flex min-w-0 items-center gap-2">
                <Building2 className="h-3.5 w-3.5 shrink-0 text-[#F26B48]" />
                <span className="truncate font-medium text-white">
                  {activeTeam ? activeTeam.name : "Select Team"}
                </span>
              </div>
              <ChevronDown className="h-3.5 w-3.5 shrink-0 text-white/60" />
            </button>

            {teamMenuOpen ? (
              <div className="absolute left-0 right-0 z-50 mt-2 rounded-[20px] border border-white/15 bg-[#262628] p-1.5 text-white shadow-2xl">
                <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-white/45">
                  Teams ({teams.length})
                </div>
                <div className="max-h-48 overflow-y-auto">
                  {teams.length === 0 ? (
                    <div className="px-2.5 py-2 text-xs text-white/60">
                      No teams yet.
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
                            "flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-left text-xs transition-colors",
                            selected
                              ? "bg-white/15 font-semibold text-white"
                              : "text-white/75 hover:bg-white/10 hover:text-white",
                          )}
                        >
                          <div className="min-w-0 pr-2">
                            <div className="truncate">{team.name}</div>
                            <div className="truncate text-[10px] text-white/45">
                              @{team.slug} · {team.role}
                            </div>
                          </div>
                          {selected ? (
                            <Check className="h-3.5 w-3.5 shrink-0 text-[#F26B48]" />
                          ) : null}
                        </button>
                      );
                    })
                  )}
                </div>
                <div className="my-1 border-t border-white/10" />
                <button
                  type="button"
                  onClick={() => {
                    setTeamMenuOpen(false);
                    setCreateTeamOpen(true);
                  }}
                  className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-xs font-medium text-[#F26B48] hover:bg-white/10"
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
                    className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-xs font-medium text-white/85 hover:bg-white/10"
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
        </div>

        {/* Circular-Icon Navigation matching reference */}
        <nav aria-label="Primary navigation" className="space-y-2.5 pt-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  "group flex items-center justify-between gap-3 rounded-full py-1 pr-2 transition-colors",
                  item.active
                    ? "text-white"
                    : "text-[#A1A1A6] hover:text-white",
                )}
              >
                <span className="flex min-w-0 items-center gap-3">
                  <span
                    className={cn(
                      "flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-all",
                      item.active
                        ? "bg-white text-[#E85D3F] shadow-[0_6px_16px_-2px_rgba(0,0,0,0.35)]"
                        : "bg-white/10 text-white/80 group-hover:bg-white/15 group-hover:text-white",
                    )}
                  >
                    <Icon className="h-4 w-4" />
                  </span>
                  <span
                    className={cn(
                      "truncate text-[13px]",
                      item.active ? "font-semibold" : "font-medium",
                    )}
                  >
                    {item.label}
                  </span>
                </span>
                {item.badge && item.badge > 0 ? (
                  <span className="inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-[#E85D3F] px-1.5 text-[10px] font-bold text-white shadow-sm">
                    {item.badge > 99 ? "99+" : item.badge}
                  </span>
                ) : null}
              </Link>
            );
          })}

          <button
            type="button"
            onClick={() => setCreateTeamOpen(true)}
            className="group flex w-full items-center gap-3 rounded-full py-1 pr-2 text-left text-[#A1A1A6] transition-colors hover:text-white"
          >
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/10 text-white/80 transition-colors group-hover:bg-white/15 group-hover:text-white">
              <Plus className="h-4 w-4" />
            </span>
            <span className="truncate text-[13px] font-medium">New Team</span>
          </button>

          {activeTeam && activeTeam.role === "admin" ? (
            <button
              type="button"
              onClick={() => setAddMemberOpen(true)}
              className="group flex w-full items-center gap-3 rounded-full py-1 pr-2 text-left text-[#A1A1A6] transition-colors hover:text-white"
            >
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/10 text-white/80 transition-colors group-hover:bg-white/15 group-hover:text-white">
                <UserPlus className="h-4 w-4" />
              </span>
              <span className="truncate text-[13px] font-medium">
                Invite Member
              </span>
            </button>
          ) : null}

          <button
            type="button"
            onClick={() => {
              setSidebarOpen(false);
              setAppearanceOpen(true);
            }}
            className="group flex w-full items-center gap-3 rounded-full py-1 pr-2 text-left text-[#A1A1A6] transition-colors hover:text-white"
          >
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/10 text-white/80 transition-colors group-hover:bg-white/15 group-hover:text-white">
              <Palette className="h-4 w-4" />
            </span>
            <span className="truncate text-[13px] font-medium">
              Theme &amp; Font
            </span>
          </button>
          <button
            type="button"
            onClick={() => {
              setSidebarOpen(false);
              setMcpOpen(true);
            }}
            className="group flex w-full items-center gap-3 rounded-full py-1 pr-2 text-left text-[#A1A1A6] transition-colors hover:text-white"
          >
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/10 text-white/80 transition-colors group-hover:bg-white/15 group-hover:text-white">
              <Plug className="h-4 w-4" />
            </span>
            <span className="truncate text-[13px] font-medium">
              Connect MCP
            </span>
          </button>
        </nav>
      </div>

      {/* Bottom Dark Promo Card + Compact Profile */}
      <div className="space-y-3">
        <div className="relative overflow-hidden rounded-[22px] border border-white/10 bg-[#242426]/95 p-4">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -bottom-8 -right-8 h-32 w-32 rounded-full"
            style={{
              background:
                "radial-gradient(circle, rgba(232,93,63,0.38) 0%, rgba(232,93,63,0) 70%)",
            }}
          />
          <Zap
            aria-hidden="true"
            className="pointer-events-none absolute bottom-2 right-3 h-10 w-10 text-[#E85D3F]/30"
          />
          <div className="relative z-10">
            <h3 className="text-sm font-semibold text-white">
              Share team docs?
            </h3>
            <p className="mt-1 text-[11px] leading-relaxed text-[#A1A1A6]">
              Upload files with Public or Private OpenFGA visibility controls.
            </p>
            <button
              type="button"
              onClick={triggerUpload}
              disabled={!activeTeam}
              className="mt-3.5 inline-flex items-center gap-1.5 rounded-full bg-white px-4 py-1.5 text-xs font-semibold text-[#18181B] shadow-md transition-all hover:bg-neutral-100 active:scale-[0.98] disabled:opacity-50"
            >
              Upload Document
            </button>
          </div>
        </div>

        {/* User Profile + Sign Out */}
        <div className="flex items-center justify-between gap-2 px-1 pt-0.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="relative flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/15 text-xs font-semibold text-white">
              {getInitials(user.display_name)}
              <span
                title={
                  sseConnected
                    ? "Connected to real-time SSE notifications"
                    : "Reconnecting SSE"
                }
                className={cn(
                  "absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-[#29292B]",
                  sseConnected ? "bg-emerald-400" : "bg-amber-400",
                )}
              />
            </div>
            <div className="min-w-0">
              <div className="truncate text-xs font-medium text-white">
                {user.display_name}
              </div>
              <div className="truncate text-[10px] text-[#A1A1A6]">
                {user.email}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              logout();
              router.push("/login");
            }}
            title="Sign out"
            aria-label="Sign out"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/10 text-white/80 transition-colors hover:bg-[#E85D3F] hover:text-white"
          >
            <LogOut className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="bg-stone-canvas flex min-h-screen items-stretch p-2.5 sm:p-4 lg:p-5">
      <div className="flex w-full items-stretch gap-3 lg:gap-5">
        {/* Desktop Floating Dark Charcoal Sidebar */}
        <aside className="bg-sidebar-panel hidden lg:flex lg:w-[244px] xl:w-[260px] lg:shrink-0 lg:flex-col lg:rounded-[28px] lg:border lg:border-white/15 lg:p-4 lg:shadow-[0_20px_50px_-12px_rgba(0,0,0,0.35)]">
          {sidebarContent}
        </aside>

        {/* Mobile Slide-Over Sidebar */}
        {sidebarOpen ? (
          <div className="fixed inset-0 z-[60] flex p-3 lg:hidden">
            <div
              className="fixed inset-0 bg-black/45 backdrop-blur-sm"
              onClick={() => setSidebarOpen(false)}
            />
            <aside className="bg-sidebar-panel relative z-10 flex h-full w-[256px] max-w-[85vw] flex-col rounded-[28px] border border-white/15 p-4 shadow-[0_24px_60px_-12px_rgba(0,0,0,0.5)]">
              {sidebarContent}
            </aside>
          </div>
        ) : null}

        {/* Right Floating Light Frosted Main Panel */}
        <div className="bg-main-panel flex min-w-0 flex-1 flex-col rounded-[28px] border border-white/80 p-4 shadow-[0_24px_60px_-15px_rgba(0,0,0,0.2)] sm:p-6 lg:p-7">
          {/* Mobile / Tablet Contextual Top Strip */}
          <div className="mb-4 flex items-center justify-between gap-2 lg:hidden">
            <div className="flex min-w-0 items-center gap-2">
              <button
                type="button"
                onClick={() => setSidebarOpen(true)}
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white text-[#141415] shadow-sm"
                aria-label="Open navigation menu"
              >
                <Menu className="h-4 w-4" />
              </button>
              {activeTeam ? (
                <span className="truncate rounded-full bg-white/85 px-3 py-1 text-xs font-semibold text-[#141415] shadow-sm">
                  {activeTeam.name}
                </span>
              ) : null}
            </div>

            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={() => setMcpOpen(true)}
                aria-label="Connect MCP Server"
                className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-white text-[#141415] shadow-sm transition-shadow hover:shadow-md"
                title="Connect MCP (Claude / OpenAI)"
              >
                <Plug className="h-4 w-4 text-[#E85D3F]" />
              </button>
              <button
                type="button"
                onClick={() => setAppearanceOpen(true)}
                aria-label="Theme and font settings"
                className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-white text-[#141415] shadow-sm transition-shadow hover:shadow-md"
                title="Theme & Font Size"
              >
                <Palette className="h-4 w-4 text-[#E85D3F]" />
              </button>
              <Link
                href="/chat"
                className="inline-flex h-9 items-center gap-1.5 rounded-full bg-gradient-to-r from-[#F06846] to-[#DF5230] px-3.5 text-xs font-semibold text-white shadow-[0_6px_18px_-4px_rgba(232,93,63,0.45)] transition-all hover:brightness-105"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>AI Chatbot</span>
              </Link>
              {headerAction ?? (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={triggerUpload}
                  disabled={!activeTeam}
                >
                  <Upload className="h-3.5 w-3.5" />
                  <span>Upload</span>
                </Button>
              )}
              <Link
                href="/requests"
                className="relative inline-flex h-9 w-9 items-center justify-center rounded-full bg-white text-[#141415] shadow-sm"
                aria-label={`Approvals Inbox (${pendingInboxCount} pending)`}
              >
                <Bell className="h-4 w-4" />
                {pendingInboxCount > 0 ? (
                  <span className="absolute -right-0.5 -top-0.5 inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#E85D3F] px-1 text-[9px] font-bold text-white">
                    {pendingInboxCount > 99 ? "99+" : pendingInboxCount}
                  </span>
                ) : null}
              </Link>
            </div>
          </div>

          {/* Main Content */}
          <main className="flex flex-1 flex-col">
            {teams.length === 0 ? (
              <div className="mx-auto my-auto max-w-md rounded-[24px] bg-white p-8 text-center shadow-[0_12px_32px_-8px_rgba(0,0,0,0.08)]">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-gradient-to-br from-[#F26B48] to-[#D94E2E] text-white shadow-[0_8px_18px_-4px_rgba(232,93,63,0.5)]">
                  <Users className="h-6 w-6" />
                </div>
                <h2 className="mt-4 text-lg font-semibold text-[#141415]">
                  Create your first team workspace
                </h2>
                <p className="mt-1.5 text-sm text-[#71717A]">
                  Documents and Q&amp;A permissions are scoped per team. Create
                  a team to upload files, invite members, and ask grounded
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
      </div>

      <CreateTeamModal
        open={createTeamOpen}
        onOpenChange={setCreateTeamOpen}
      />
      <AddMemberModal open={addMemberOpen} onOpenChange={setAddMemberOpen} />
      <AppearanceModal open={appearanceOpen} onOpenChange={setAppearanceOpen} />
      <McpConnectModal open={mcpOpen} onOpenChange={setMcpOpen} />
      {!onUploadClick ? (
        <UploadDocumentModal
          open={internalUploadOpen}
          onOpenChange={setInternalUploadOpen}
        />
      ) : null}
    </div>
  );
}
