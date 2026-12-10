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
            Permission-Aware CRAG + GraphRAG
          </p>
        </div>
      </div>

      <Card className="w-full max-w-md shadow-[6px_6px_0px_0px_#000]">
        <CardHeader className="space-y-1 border-b-2 border-black bg-[#FFFDF7] pb-4">
          <CardTitle className="text-xl font-black uppercase tracking-tight">
            Create your account
          </CardTitle>
          <CardDescription className="font-medium text-neutral-700">
            Join a team workspace, upload public or private docs, and
            collaborate safely.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5 pt-5">
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <label
                htmlFor="reg-name"
                className="font-mono text-[11px] font-bold uppercase tracking-wider text-black"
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
                className="font-mono text-[11px] font-bold uppercase tracking-wider text-black"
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
                className="font-mono text-[11px] font-bold uppercase tracking-wider text-black"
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
              <div className="border-2 border-black bg-[#FF6B6B] px-3 py-2 text-xs font-bold text-black">
                {error}
              </div>
            ) : null}

            <Button type="submit" className="h-10 w-full" disabled={submitting}>
              <UserPlus className="h-3.5 w-3.5" />
              {submitting ? "Creating account..." : "Create Account"}
            </Button>
          </form>

          <p className="text-center text-xs font-medium text-neutral-700">
            Already have an account or testing locally?{" "}
            <Link
              href="/login"
              className="font-black text-black underline decoration-2 hover:bg-[#FFE500]"
            >
              Sign in with demo accounts
            </Link>
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
