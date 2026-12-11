"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ShieldCheck, UserPlus } from "lucide-react";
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

export default function RegisterPage() {
  const router = useRouter();
  const { register, user, isHydrating } = useWorkspace();
  const [displayName, setDisplayName] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!isHydrating && user) {
      router.replace("/");
    }
  }, [isHydrating, user, router]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (password.length < 8) {
      setError("Password must be at least 8 characters.");
      return;
    }
    setSubmitting(true);
    try {
      await register({
        display_name: displayName.trim(),
        email: email.trim(),
        password,
      });
      router.push("/");
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : "Registration failed. Please try again.",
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
            Permission-Aware CRAG + GraphRAG
          </p>
        </div>
      </div>

      <Card className="w-full max-w-md rounded-[28px] border border-white/80 bg-[#F7F7F8]/95 shadow-[0_24px_60px_-15px_rgba(0,0,0,0.22)]">
        <CardHeader className="space-y-1 pb-4">
          <CardTitle className="text-xl font-semibold tracking-tight text-[#141415]">
            Create your account
          </CardTitle>
          <CardDescription>
            Join a team workspace, upload public or private docs, and
            collaborate safely.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <label
                htmlFor="reg-name"
                className="text-xs font-semibold text-[#3F3F46]"
              >
                Display Name
              </label>
              <Input
                id="reg-name"
                placeholder="Alice Chen"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                required
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="reg-email"
                className="text-xs font-semibold text-[#3F3F46]"
              >
                Email Address
              </label>
              <Input
                id="reg-email"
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
                htmlFor="reg-password"
                className="text-xs font-semibold text-[#3F3F46]"
              >
                Password (min 8 chars)
              </label>
              <Input
                id="reg-password"
                type="password"
                autoComplete="new-password"
                placeholder="strong-password"
                minLength={8}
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
              <UserPlus className="h-3.5 w-3.5" />
              {submitting ? "Creating account..." : "Create Account"}
            </Button>
          </form>

          <p className="text-center text-xs text-[#71717A]">
            Already have an account or testing locally?{" "}
            <Link
              href="/login"
              className="font-semibold text-[#E85D3F] hover:underline"
            >
              Sign in with demo accounts
            </Link>
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
