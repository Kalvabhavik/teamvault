"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Lock, ShieldCheck, Sparkles, UserCheck } from "lucide-react";
import { useWorkspace } from "@/contexts/workspace-context";
import { ApiClientError } from "@/lib/api";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";

const DEMO_ACCOUNTS = [
  {
    label: "Prof. Alice Rao — Owner",
    email: "alice@college.edu",
    password: "password123",
    badge: "Owner / Admin",
  },
  {
    label: "Bob Student — Teammate",
    email: "bob@college.edu",
    password: "password123",
    badge: "Member",
  },
];

export default function LoginPage() {
  const router = useRouter();
  const { login, user, isHydrating } = useWorkspace();
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [filledHint, setFilledHint] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!isHydrating && user) {
      router.replace("/");
    }
  }, [isHydrating, user, router]);

  const handleQuickFill = (account: (typeof DEMO_ACCOUNTS)[number]) => {
    setEmail(account.email);
    setPassword(account.password);
    setError(null);
    setFilledHint(`Filled credentials for ${account.label}.`);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await login({ email: email.trim(), password });
      router.push("/");
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : "Sign in failed. Please verify your credentials.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="bg-stone-canvas flex min-h-screen flex-col items-center justify-center px-4 py-10">
      <div className="mb-6 flex items-center gap-3">
        <div className="flex h-11 w-11 items-center justify-center rounded-full bg-gradient-to-br from-[#F26B48] to-[#D94E2E] text-white shadow-[0_10px_24px_-4px_rgba(232,93,63,0.55)]">
          <ShieldCheck className="h-5 w-5" />
        </div>
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-semibold tracking-tight text-[#141415]">
              TeamVault
            </h1>
            <span className="rounded-full bg-[#29292B] px-2.5 py-0.5 text-[10px] font-semibold text-white">
              CRAG + Graph
            </span>
          </div>
          <p className="text-xs text-[#3F3F46]">
            Zero-Leakage Collaborative Q&amp;A
          </p>
        </div>
      </div>

      <Card className="w-full max-w-md rounded-[28px] border border-white/80 bg-[#F7F7F8]/95 shadow-[0_24px_60px_-15px_rgba(0,0,0,0.22)]">
        <CardHeader className="space-y-1 pb-4">
          <CardTitle className="text-xl font-semibold tracking-tight text-[#141415]">
            Sign in to workspace
          </CardTitle>
          <CardDescription>
            Access team documents, grounded CRAG answers, and approval requests.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          {/* One-Click Demo Account Quick-Fill */}
          <div className="rounded-[20px] bg-[#E7E7E9] p-3.5">
            <div className="mb-2.5 flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#3F3F46]">
                <Sparkles className="h-3.5 w-3.5 text-[#E85D3F]" />
                One-Click Demo Quick-Fill
              </span>
              <span className="rounded-full bg-white px-2 py-0.5 font-mono text-[10px] font-medium text-[#52525B]">
                password123
              </span>
            </div>
            <div className="grid grid-cols-1 gap-2">
              {DEMO_ACCOUNTS.map((account) => (
                <button
                  key={account.email}
                  type="button"
                  onClick={() => handleQuickFill(account)}
                  className="flex items-center justify-between gap-2 rounded-2xl bg-white px-3.5 py-2.5 text-left shadow-sm transition-all hover:-translate-y-0.5 hover:shadow-md"
                >
                  <div className="min-w-0">
                    <div className="truncate text-xs font-semibold text-[#141415]">
                      {account.label}
                    </div>
                    <div className="truncate font-mono text-[11px] text-[#71717A]">
                      {account.email}
                    </div>
                  </div>
                  <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#E85D3F]/12 px-2.5 py-0.5 text-[10px] font-semibold text-[#C84326]">
                    <UserCheck className="h-3 w-3" />
                    {account.badge}
                  </span>
                </button>
              ))}
            </div>
            {filledHint ? (
              <p className="mt-2.5 rounded-xl bg-emerald-500/15 px-3 py-1.5 text-[11px] font-medium text-emerald-800">
                {filledHint}
              </p>
            ) : null}
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <label
                htmlFor="login-email"
                className="text-xs font-semibold text-[#3F3F46]"
              >
                Email Address
              </label>
              <Input
                id="login-email"
                type="email"
                autoComplete="email"
                placeholder="alice@college.edu"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="login-password"
                className="text-xs font-semibold text-[#3F3F46]"
              >
                Password
              </label>
              <Input
                id="login-password"
                type="password"
                autoComplete="current-password"
                placeholder="••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </div>

            {error ? (
              <div className="rounded-2xl bg-rose-500/12 px-3.5 py-2.5 text-xs font-medium text-rose-800">
                {error}
              </div>
            ) : null}

            <Button type="submit" className="h-10 w-full" disabled={submitting}>
              <Lock className="h-3.5 w-3.5" />
              {submitting ? "Signing in..." : "Sign In"}
            </Button>
          </form>

          <p className="text-center text-xs text-[#71717A]">
            New to TeamVault?{" "}
            <Link
              href="/register"
              className="font-semibold text-[#E85D3F] hover:underline"
            >
              Create an account
            </Link>
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
