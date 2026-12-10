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
    <div className="flex min-h-screen flex-col items-center justify-center bg-gradient-to-b from-slate-50 via-slate-50 to-indigo-50/40 px-4 py-10">
      <div className="mb-6 flex items-center gap-3">
        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-sm">
          <ShieldCheck className="h-5 w-5" />
        </div>
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-lg font-bold tracking-tight text-slate-900">
              Team-RAG
            </h1>
            <span className="rounded-md bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700">
              CRAG + Graph
            </span>
          </div>
          <p className="text-xs text-slate-500">
            Zero-Leakage Collaborative Q&amp;A
          </p>
        </div>
      </div>

      <Card className="w-full max-w-md border-slate-200/90 shadow-xl shadow-slate-200/60">
        <CardHeader className="space-y-1 pb-4">
          <CardTitle className="text-xl">Sign in to your workspace</CardTitle>
          <CardDescription>
            Access team documents, grounded CRAG answers, and approval requests.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          {/* One-Click Demo Account Quick-Fill */}
          <div className="rounded-xl border border-indigo-100 bg-indigo-50/45 p-3">
            <div className="mb-2 flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-indigo-800">
                <Sparkles className="h-3.5 w-3.5 text-indigo-600" />
                One-Click Demo Quick-Fill
              </span>
              <span className="font-mono text-[10px] text-slate-500">
                password123
              </span>
            </div>
            <div className="grid grid-cols-1 gap-2">
              {DEMO_ACCOUNTS.map((account) => (
                <button
                  key={account.email}
                  type="button"
                  onClick={() => handleQuickFill(account)}
                  className="flex items-center justify-between gap-2 rounded-lg border border-indigo-200/80 bg-white px-3 py-2 text-left transition-colors hover:border-indigo-400 hover:bg-indigo-50/50"
                >
                  <div className="min-w-0">
                    <div className="truncate text-xs font-semibold text-slate-900">
                      {account.label}
                    </div>
                    <div className="truncate font-mono text-[11px] text-slate-500">
                      {account.email}
                    </div>
                  </div>
                  <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-700">
                    <UserCheck className="h-3 w-3 text-indigo-600" />
                    {account.badge}
                  </span>
                </button>
              ))}
            </div>
            {filledHint ? (
              <p className="mt-2 text-[11px] font-medium text-indigo-700">
                {filledHint}
              </p>
            ) : null}
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <label
                htmlFor="login-email"
                className="text-xs font-medium text-slate-700"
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
                className="text-xs font-medium text-slate-700"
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
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                {error}
              </div>
            ) : null}

            <Button type="submit" className="h-10 w-full" disabled={submitting}>
              <Lock className="h-3.5 w-3.5" />
              {submitting ? "Signing in..." : "Sign In"}
            </Button>
          </form>

          <p className="text-center text-xs text-slate-500">
            New to Team-RAG?{" "}
            <Link
              href="/register"
              className="font-semibold text-indigo-600 hover:text-indigo-700"
            >
              Create an account
            </Link>
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
