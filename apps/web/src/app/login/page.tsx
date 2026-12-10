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
    <div className="bg-brutal-grid flex min-h-screen flex-col items-center justify-center px-4 py-10">
      <div className="mb-6 flex items-center gap-3">
        <div className="flex h-11 w-11 items-center justify-center border-2 border-black bg-[#FFE500] text-black shadow-[3px_3px_0px_0px_#000]">
          <ShieldCheck className="h-5 w-5" />
        </div>
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-black uppercase tracking-tight text-black">
              Team-RAG
            </h1>
            <span className="border-2 border-black bg-[#70E1FF] px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase text-black">
              CRAG + Graph
            </span>
          </div>
          <p className="font-mono text-[11px] font-bold uppercase text-neutral-700">
            Zero-Leakage Collaborative Q&amp;A
          </p>
        </div>
      </div>

      <Card className="w-full max-w-md shadow-[6px_6px_0px_0px_#000]">
        <CardHeader className="space-y-1 border-b-2 border-black bg-[#FFFDF7] pb-4">
          <CardTitle className="text-xl font-black uppercase tracking-tight">
            Sign in to workspace
          </CardTitle>
          <CardDescription className="font-medium text-neutral-700">
            Access team documents, grounded CRAG answers, and approval requests.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5 pt-5">
          {/* One-Click Demo Account Quick-Fill */}
          <div className="border-2 border-black bg-[#FFF3CC] p-3 shadow-[3px_3px_0px_0px_#000]">
            <div className="mb-2.5 flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-wider text-black">
                <Sparkles className="h-3.5 w-3.5" />
                One-Click Demo Quick-Fill
              </span>
              <span className="border border-black bg-white px-1.5 py-0.5 font-mono text-[10px] font-bold text-black">
                password123
              </span>
            </div>
            <div className="grid grid-cols-1 gap-2">
              {DEMO_ACCOUNTS.map((account) => (
                <button
                  key={account.email}
                  type="button"
                  onClick={() => handleQuickFill(account)}
                  className="flex items-center justify-between gap-2 border-2 border-black bg-white px-3 py-2 text-left shadow-[2px_2px_0px_0px_#000] transition-all hover:-translate-x-[1px] hover:-translate-y-[1px] hover:bg-[#FFE500] hover:shadow-[3px_3px_0px_0px_#000]"
                >
                  <div className="min-w-0">
                    <div className="truncate text-xs font-black text-black">
                      {account.label}
                    </div>
                    <div className="truncate font-mono text-[11px] font-medium text-neutral-700">
                      {account.email}
                    </div>
                  </div>
                  <span className="inline-flex shrink-0 items-center gap-1 border border-black bg-[#70E1FF] px-2 py-0.5 font-mono text-[10px] font-bold uppercase text-black">
                    <UserCheck className="h-3 w-3" />
                    {account.badge}
                  </span>
                </button>
              ))}
            </div>
            {filledHint ? (
              <p className="mt-2.5 border border-black bg-[#7DF9AA] px-2 py-1 font-mono text-[11px] font-bold text-black">
                {filledHint}
              </p>
            ) : null}
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <label
                htmlFor="login-email"
                className="font-mono text-[11px] font-bold uppercase tracking-wider text-black"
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
                className="font-mono text-[11px] font-bold uppercase tracking-wider text-black"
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
              <div className="border-2 border-black bg-[#FF6B6B] px-3 py-2 text-xs font-bold text-black">
                {error}
              </div>
            ) : null}

            <Button type="submit" className="h-10 w-full" disabled={submitting}>
              <Lock className="h-3.5 w-3.5" />
              {submitting ? "Signing in..." : "Sign In"}
            </Button>
          </form>

          <p className="text-center text-xs font-medium text-neutral-700">
            New to Team-RAG?{" "}
            <Link
              href="/register"
              className="font-black text-black underline decoration-2 hover:bg-[#FFE500]"
            >
              Create an account
            </Link>
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
