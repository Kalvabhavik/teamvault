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
  MessageSquareText,
  Plus,
  ShieldCheck,
  UserPlus,
  Users,
} from "lucide-react";
import { useWorkspace } from "@/contexts/workspace-context";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { AddMemberModal, CreateTeamModal } from "@/components/team-modals";
import { cn } from "@/lib/utils";

interface WorkspaceShellProps {
  children: React.ReactNode;
  headerAction?: React.ReactNode;
}

export function WorkspaceShell({
  children,
  headerAction,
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

  const [teamMenuOpen, setTeamMenuOpen] = React.useState(false);
  const [createTeamOpen, setCreateTeamOpen] = React.useState(false);
  const [addMemberOpen, setAddMemberOpen] = React.useState(false);
  const menuRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    if (!isHydrating && !user) {
      router.replace("/login");
    }
  }, [isHydrating, user, router]);

  React.useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setTeamMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  if (isHydrating || !user) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50">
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

  return (
    <div className="flex min-h-screen flex-col bg-slate-50">
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6">
          {/* Left: Brand + Team Switcher */}
          <div className="flex items-center gap-3">
            <Link href="/" className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-600 text-white shadow-sm">
                <ShieldCheck className="h-4 w-4" />
              </div>
              <div className="hidden sm:block">
                <span className="text-sm font-bold tracking-tight text-slate-900">
                  Team-RAG
                </span>
                <span className="ml-1.5 rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700">
                  CRAG + Graph
                </span>
              </div>
            </Link>

            <div className="h-5 w-px bg-slate-200" />

            {/* Team Switcher Dropdown */}
            <div className="relative" ref={menuRef}>
              <button
                type="button"
                onClick={() => setTeamMenuOpen((v) => !v)}
                className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-left text-xs shadow-sm transition-colors hover:bg-slate-50"
                aria-expanded={teamMenuOpen}
                aria-label="Switch active team"
              >
                <Building2 className="h-3.5 w-3.5 text-indigo-600" />
                <span className="max-w-[140px] truncate font-medium text-slate-900 sm:max-w-[200px]">
                  {activeTeam ? activeTeam.name : "Select Team"}
                </span>
                {activeTeam ? (
                  <Badge
                    variant={
                      activeTeam.role === "admin" ? "default" : "secondary"
                    }
                    className="hidden px-1.5 py-0 text-[10px] sm:inline-flex"
                  >
                    {activeTeam.role}
                  </Badge>
                ) : null}
                <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
              </button>

              {teamMenuOpen ? (
                <div className="absolute left-0 mt-1.5 w-72 rounded-xl border border-slate-200 bg-white p-1.5 shadow-lg">
                  <div className="px-2.5 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    Your Teams ({teams.length})
                  </div>
                  <div className="max-h-56 overflow-y-auto">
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
                                ? "bg-indigo-50 text-indigo-900"
                                : "text-slate-700 hover:bg-slate-50",
                            )}
                          >
                            <div className="min-w-0 pr-2">
                              <div className="truncate font-medium">
                                {team.name}
                              </div>
                              <div className="truncate text-[11px] text-slate-400">
                                @{team.slug}
                              </div>
                            </div>
                            <div className="flex items-center gap-1.5">
                              <Badge
                                variant={
                                  team.role === "admin"
                                    ? "default"
                                    : "secondary"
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
                      <UserPlus className="h-3.5 w-3.5 text-slate-500" />
                      Add Member to {activeTeam.name}
                    </button>
                  ) : null}
                </div>
              ) : null}
            </div>
          </div>

          {/* Center: Navigation */}
          <nav className="hidden items-center gap-1 md:flex">
            {navItems.map((item) => {
              const Icon = item.icon;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={cn(
                    "inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors",
                    item.active
                      ? "bg-indigo-50 text-indigo-700"
                      : "text-slate-600 hover:bg-slate-100 hover:text-slate-900",
                  )}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{item.label}</span>
                  {item.badge && item.badge > 0 ? (
                    <span className="inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-bold text-white">
                      {item.badge}
                    </span>
                  ) : null}
                </Link>
              );
            })}
          </nav>

          {/* Right: Header Action, Live Bell, Profile */}
          <div className="flex items-center gap-2.5">
            {headerAction}

            <div
              className="hidden items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] text-slate-500 lg:inline-flex"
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
              {sseConnected ? "Live" : "Syncing"}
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

            <div className="hidden items-center gap-2 border-l border-slate-200 pl-2.5 sm:flex">
              <div className="text-right">
                <div className="text-xs font-medium text-slate-900">
                  {user.display_name}
                </div>
                <div className="text-[10px] text-slate-400">{user.email}</div>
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
              >
                <LogOut className="h-4 w-4 text-slate-500" />
              </Button>
            </div>
          </div>
        </div>

        {/* Mobile Nav */}
        <div className="flex items-center justify-around border-t border-slate-100 px-2 py-1.5 md:hidden">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  "flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium",
                  item.active
                    ? "bg-indigo-50 text-indigo-700"
                    : "text-slate-600",
                )}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{item.label}</span>
                {item.badge && item.badge > 0 ? (
                  <span className="rounded-full bg-rose-600 px-1.5 text-[10px] font-bold text-white">
                    {item.badge}
                  </span>
                ) : null}
              </Link>
            );
          })}
        </div>
      </header>

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6">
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
              team to upload files, invite members, and ask grounded questions.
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

      <CreateTeamModal
        open={createTeamOpen}
        onOpenChange={setCreateTeamOpen}
      />
      <AddMemberModal open={addMemberOpen} onOpenChange={setAddMemberOpen} />
    </div>
  );
}
