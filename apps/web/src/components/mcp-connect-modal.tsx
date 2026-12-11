"use client";

import * as React from "react";
import { Check, Copy, Eye, EyeOff, Globe, Plug, ShieldCheck, Terminal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { getApiBaseUrl, getStoredToken } from "@/lib/api";
import { cn } from "@/lib/utils";

interface McpConnectModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

type McpTab = "remote" | "stdio";

export function McpConnectModal({ open, onOpenChange }: McpConnectModalProps) {
  const [tab, setTab] = React.useState<McpTab>("remote");
  const [token, setToken] = React.useState<string>("");
  const [showToken, setShowToken] = React.useState(false);
  const [originUrl, setOriginUrl] = React.useState("http://localhost:8000");
  const [copiedKey, setCopiedKey] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!open) return;
    setToken(getStoredToken() ?? "<YOUR_TEAMVAULT_JWT>");
    const configured = getApiBaseUrl();
    if (configured) {
      setOriginUrl(configured);
    } else if (typeof window !== "undefined") {
      setOriginUrl(window.location.origin);
    }
  }, [open]);

  const mcpHttpUrl = `${originUrl.replace(/\/+$/, "")}/mcp`;

  const claudeDesktopConfig = React.useMemo(
    () =>
      JSON.stringify(
        {
          mcpServers: {
            "teamvault": {
              command: "python3",
              args: ["/path/to/team-Rag/services/mcp/teamvault_mcp.py"],
              env: {
                TEAMVAULT_API_URL: originUrl.replace(/\/+$/, ""),
                TEAMVAULT_TOKEN: token || "<YOUR_TEAMVAULT_JWT>",
              },
            },
          },
        },
        null,
        2,
      ),
    [originUrl, token],
  );

  const openaiPythonSnippet = React.useMemo(
    () =>
      `from openai import OpenAI

client = OpenAI()
resp = client.responses.create(
    model="gpt-4.1",
    tools=[{
        "type": "mcp",
        "server_label": "teamvault",
        "server_url": "${mcpHttpUrl}",
        "headers": {"Authorization": "Bearer ${token || "<YOUR_TEAMVAULT_JWT>"}"},
        "require_approval": "never",
    }],
    input="Search our team docs and explain the architecture.",
)
print(resp.output_text)`,
    [mcpHttpUrl, token],
  );

  const copyValue = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // clipboard blocked
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Connect MCP Server (Claude & OpenAI)"
      description="Chat with your TeamVault workspace inside Claude, ChatGPT / OpenAI, or Cursor with full OpenFGA zero-leakage permissions."
    >
      <div className="space-y-4">
        <div className="flex items-center gap-2 rounded-full bg-black/[0.05] p-1">
          <button
            type="button"
            onClick={() => setTab("remote")}
            className={cn(
              "flex flex-1 items-center justify-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition-all",
              tab === "remote"
                ? "bg-white text-[#141415] shadow-sm"
                : "text-[#71717A] hover:text-[#141415]",
            )}
          >
            <Globe className="h-3.5 w-3.5 text-[#E85D3F]" />
            Remote HTTP (OpenAI / Claude Web)
          </button>
          <button
            type="button"
            onClick={() => setTab("stdio")}
            className={cn(
              "flex flex-1 items-center justify-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition-all",
              tab === "stdio"
                ? "bg-white text-[#141415] shadow-sm"
                : "text-[#71717A] hover:text-[#141415]",
            )}
          >
            <Terminal className="h-3.5 w-3.5 text-[#E85D3F]" />
            Claude Desktop / Cursor (stdio)
          </button>
        </div>

        {/* Auth Token Bar */}
        <div className="rounded-2xl border border-black/10 bg-black/[0.03] p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#71717A]">
              Your Personal Bearer JWT
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setShowToken((v) => !v)}
                className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-1 text-[11px] font-medium text-[#52525B] shadow-sm hover:text-[#141415]"
              >
                {showToken ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
                {showToken ? "Hide" : "Reveal"}
              </button>
              <button
                type="button"
                onClick={() => void copyValue("token", token)}
                className="inline-flex items-center gap-1 rounded-full bg-[#141415] px-2.5 py-1 text-[11px] font-semibold text-white hover:opacity-90"
              >
                {copiedKey === "token" ? (
                  <Check className="h-3 w-3 text-emerald-400" />
                ) : (
                  <Copy className="h-3 w-3" />
                )}
                {copiedKey === "token" ? "Copied" : "Copy Token"}
              </button>
            </div>
          </div>
          <div className="mt-2 truncate rounded-xl bg-white px-3 py-2 font-mono text-[11px] text-[#141415] shadow-inner">
            {showToken ? token : `${token.slice(0, 18)}••••••••••••••••••••`}
          </div>
        </div>

        {tab === "remote" ? (
          <div className="space-y-3">
            <div className="rounded-2xl border border-black/10 bg-black/[0.03] p-3">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-[#71717A]">
                  Streamable HTTP MCP URL
                </span>
                <button
                  type="button"
                  onClick={() => void copyValue("url", mcpHttpUrl)}
                  className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-1 text-[11px] font-medium text-[#141415] shadow-sm"
                >
                  {copiedKey === "url" ? (
                    <Check className="h-3 w-3 text-emerald-600" />
                  ) : (
                    <Copy className="h-3 w-3" />
                  )}
                  {copiedKey === "url" ? "Copied URL" : "Copy URL"}
                </button>
              </div>
              <pre className="mt-2 overflow-x-auto rounded-xl bg-[#18181B] p-2.5 text-[11px] text-white">
                {mcpHttpUrl}
              </pre>
            </div>

            <div className="rounded-2xl border border-black/10 bg-black/[0.03] p-3">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-[#71717A]">
                  OpenAI / ChatGPT MCP Snippet
                </span>
                <button
                  type="button"
                  onClick={() => void copyValue("openai", openaiPythonSnippet)}
                  className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-1 text-[11px] font-medium text-[#141415] shadow-sm"
                >
                  {copiedKey === "openai" ? (
                    <Check className="h-3 w-3 text-emerald-600" />
                  ) : (
                    <Copy className="h-3 w-3" />
                  )}
                  {copiedKey === "openai" ? "Copied" : "Copy Code"}
                </button>
              </div>
              <pre className="mt-2 max-h-40 overflow-auto rounded-xl bg-[#18181B] p-3 text-[11px] leading-relaxed text-neutral-200">
                {openaiPythonSnippet}
              </pre>
            </div>
          </div>
        ) : (
          <div className="rounded-2xl border border-black/10 bg-black/[0.03] p-3">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[#71717A]">
                claude_desktop_config.json / Cursor MCP
              </span>
              <button
                type="button"
                onClick={() => void copyValue("claude", claudeDesktopConfig)}
                className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-1 text-[11px] font-medium text-[#141415] shadow-sm"
              >
                {copiedKey === "claude" ? (
                  <Check className="h-3 w-3 text-emerald-600" />
                ) : (
                  <Copy className="h-3 w-3" />
                )}
                {copiedKey === "claude" ? "Copied JSON" : "Copy JSON"}
              </button>
            </div>
            <pre className="mt-2 max-h-52 overflow-auto rounded-xl bg-[#18181B] p-3 text-[11px] leading-relaxed text-neutral-200">
              {claudeDesktopConfig}
            </pre>
          </div>
        )}

        <div className="flex items-start gap-2.5 rounded-2xl bg-emerald-500/10 px-3 py-2.5 text-[11px] leading-relaxed text-emerald-900">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
          <span>
            <strong>Zero-Leakage Enforced:</strong> External clients expose{" "}
            <code>teamvault_ask</code>, <code>teamvault_list_documents</code>,{" "}
            <code>teamvault_request_access</code>, and{" "}
            <code>teamvault_adopt_feed_post</code> through OpenFGA — locked private
            chunks never leave your server until approved.
          </span>
        </div>

        <div className="flex items-center justify-between pt-1">
          <span className="inline-flex items-center gap-1.5 text-[11px] text-[#71717A]">
            <Plug className="h-3.5 w-3.5 text-[#E85D3F]" />
            Protocol: MCP 2025-03-26
          </span>
          <Button type="button" onClick={() => onOpenChange(false)}>
            Done
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
