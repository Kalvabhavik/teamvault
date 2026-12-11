"use client";

import * as React from "react";
import { Check, Copy } from "lucide-react";
import { cn } from "@/lib/utils";
import type { CitationItem } from "@/types/api";

function CodeBlockCard({ lang, code }: { lang: string; code: string }) {
  const [copied, setCopied] = React.useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard API unavailable
    }
  };

  return (
    <div className="overflow-hidden rounded-2xl bg-[#29292B] text-white">
      <div className="flex items-center justify-between border-b border-white/10 px-3 py-1.5 font-mono text-[10px] uppercase tracking-wider text-white/65">
        <span>{lang || "code"}</span>
        <button
          type="button"
          onClick={() => void handleCopy()}
          className="inline-flex items-center gap-1 rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-medium normal-case text-white/85 transition-colors hover:bg-white/20"
        >
          {copied ? (
            <>
              <Check className="h-3 w-3 text-emerald-400" /> Copied
            </>
          ) : (
            <>
              <Copy className="h-3 w-3" /> Copy
            </>
          )}
        </button>
      </div>
      <pre className="overflow-x-auto p-3 font-mono text-[11px] leading-relaxed">
        <code>{code}</code>
      </pre>
    </div>
  );
}

interface MarkdownAnswerProps {
  text: string;
  citations: CitationItem[];
  onOpenCitation: (index: number) => void;
}

function renderInlineTokens(
  text: string,
  citations: CitationItem[],
  onOpenCitation: (index: number) => void,
  keyPrefix = "inline",
): React.ReactNode[] {
  const tokenRegex = /(`[^`]+`|\*\*[^*\n]+\*\*|\*[^*\n]+\*|\[\d+\])/g;
  const nodes: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let partIdx = 0;

  while ((match = tokenRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }

    const token = match[0];
    const key = `${keyPrefix}-${partIdx++}`;

    if (token.startsWith("`") && token.endsWith("`") && token.length >= 2) {
      nodes.push(
        <code
          key={key}
          className="rounded-md bg-[#F3F3F4] px-1.5 py-0.5 font-mono text-[11px] font-medium text-[#141415]"
        >
          {token.slice(1, -1)}
        </code>,
      );
    } else if (
      token.startsWith("**") &&
      token.endsWith("**") &&
      token.length >= 4
    ) {
      nodes.push(
        <strong key={key} className="font-semibold text-[#141415]">
          {renderInlineTokens(
            token.slice(2, -2),
            citations,
            onOpenCitation,
            `${key}-b`,
          )}
        </strong>,
      );
    } else if (
      token.startsWith("*") &&
      token.endsWith("*") &&
      token.length >= 2
    ) {
      nodes.push(
        <em key={key} className="italic text-[#27272A]">
          {renderInlineTokens(
            token.slice(1, -1),
            citations,
            onOpenCitation,
            `${key}-i`,
          )}
        </em>,
      );
    } else {
      const citMatch = token.match(/^\[(\d+)\]$/);
      if (citMatch) {
        const oneBased = Number(citMatch[1]);
        const targetIdx = Math.max(0, oneBased - 1);
        const hasCitation = targetIdx < citations.length;
        nodes.push(
          <button
            key={key}
            type="button"
            disabled={!hasCitation}
            onClick={() => hasCitation && onOpenCitation(targetIdx)}
            title={
              hasCitation
                ? `Inspect source [${oneBased}]: ${citations[targetIdx].title}`
                : `Citation [${oneBased}]`
            }
            className={cn(
              "mx-0.5 inline-flex h-5 items-center rounded-full px-1.5 text-[10px] font-semibold align-baseline transition-colors",
              hasCitation
                ? "cursor-pointer bg-[#E85D3F]/12 text-[#C84326] hover:bg-[#E85D3F] hover:text-white"
                : "cursor-default bg-[#F3F3F4] text-[#71717A]",
            )}
          >
            [{oneBased}]
          </button>,
        );
      } else {
        nodes.push(token);
      }
    }

    lastIndex = tokenRegex.lastIndex;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }

  return nodes;
}

type Block =
  | { type: "heading"; level: 1 | 2 | 3; text: string }
  | { type: "ul"; items: string[] }
  | { type: "ol"; items: string[] }
  | { type: "blockquote"; lines: string[] }
  | { type: "code"; lang: string; code: string }
  | { type: "hr" }
  | { type: "paragraph"; text: string };

function parseMarkdownBlocks(raw: string): Block[] {
  const lines = raw.replace(/\r\n/g, "\n").split("\n");
  const blocks: Block[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    if (trimmed.startsWith("```")) {
      const lang = trimmed.slice(3).trim();
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith("```")) {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length && lines[i].trim().startsWith("```")) {
        i += 1;
      }
      blocks.push({ type: "code", lang, code: codeLines.join("\n") });
      continue;
    }

    if (/^(-{3,}|\*{3,})$/.test(trimmed)) {
      blocks.push({ type: "hr" });
      i += 1;
      continue;
    }

    const headingMatch = trimmed.match(/^(#{1,3})\s+(.+)$/);
    if (headingMatch) {
      const level = Math.min(3, headingMatch[1].length) as 1 | 2 | 3;
      blocks.push({ type: "heading", level, text: headingMatch[2].trim() });
      i += 1;
      continue;
    }

    if (trimmed.startsWith("> ")) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith(">")) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ""));
        i += 1;
      }
      blocks.push({ type: "blockquote", lines: quoteLines });
      continue;
    }

    if (/^[-*•]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length) {
        const cur = lines[i].trim();
        if (/^[-*•]\s+/.test(cur)) {
          items.push(cur.replace(/^[-*•]\s+/, ""));
          i += 1;
        } else if (
          items.length > 0 &&
          cur &&
          !cur.startsWith("#") &&
          !/^\d+\.\s+/.test(cur) &&
          !cur.startsWith("```") &&
          lines[i].startsWith("  ")
        ) {
          items[items.length - 1] += ` ${cur}`;
          i += 1;
        } else {
          break;
        }
      }
      blocks.push({ type: "ul", items });
      continue;
    }

    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length) {
        const cur = lines[i].trim();
        if (/^\d+\.\s+/.test(cur)) {
          items.push(cur.replace(/^\d+\.\s+/, ""));
          i += 1;
        } else if (
          items.length > 0 &&
          cur &&
          !cur.startsWith("#") &&
          !/^[-*•]\s+/.test(cur) &&
          !cur.startsWith("```") &&
          lines[i].startsWith("  ")
        ) {
          items[items.length - 1] += ` ${cur}`;
          i += 1;
        } else {
          break;
        }
      }
      blocks.push({ type: "ol", items });
      continue;
    }

    const paraLines: string[] = [];
    while (i < lines.length) {
      const cur = lines[i].trim();
      if (
        !cur ||
        cur.startsWith("```") ||
        /^(#{1,3})\s+/.test(cur) ||
        /^[-*•]\s+/.test(cur) ||
        /^\d+\.\s+/.test(cur) ||
        cur.startsWith("> ") ||
        /^(-{3,}|\*{3,})$/.test(cur)
      ) {
        break;
      }
      paraLines.push(cur);
      i += 1;
    }
    if (paraLines.length > 0) {
      blocks.push({ type: "paragraph", text: paraLines.join(" ") });
    } else {
      i += 1;
    }
  }

  return blocks;
}

export function MarkdownAnswer({
  text,
  citations,
  onOpenCitation,
}: MarkdownAnswerProps) {
  const blocks = React.useMemo(() => parseMarkdownBlocks(text), [text]);

  if (!text) return null;

  return (
    <div className="space-y-2.5 text-[13.5px] leading-relaxed text-[#27272A]">
      {blocks.map((block, idx) => {
        if (block.type === "heading") {
          const Tag =
            block.level === 1 ? "h2" : block.level === 2 ? "h3" : "h4";
          const sizeClass =
            block.level === 1
              ? "text-sm font-semibold text-[#141415] pt-0.5"
              : block.level === 2
                ? "text-[13.5px] font-semibold text-[#141415] pt-0.5"
                : "text-[13px] font-semibold text-[#141415]";
          return (
            <Tag key={idx} className={sizeClass}>
              {renderInlineTokens(
                block.text,
                citations,
                onOpenCitation,
                `h-${idx}`,
              )}
            </Tag>
          );
        }

        if (block.type === "ul") {
          return (
            <ul
              key={idx}
              className="list-disc space-y-1 pl-4 marker:text-[#E85D3F]"
            >
              {block.items.map((item, itemIdx) => (
                <li key={itemIdx} className="pl-0.5">
                  {renderInlineTokens(
                    item,
                    citations,
                    onOpenCitation,
                    `ul-${idx}-${itemIdx}`,
                  )}
                </li>
              ))}
            </ul>
          );
        }

        if (block.type === "ol") {
          return (
            <ol
              key={idx}
              className="list-decimal space-y-1 pl-4 marker:font-semibold marker:text-[#E85D3F]"
            >
              {block.items.map((item, itemIdx) => (
                <li key={itemIdx} className="pl-0.5">
                  {renderInlineTokens(
                    item,
                    citations,
                    onOpenCitation,
                    `ol-${idx}-${itemIdx}`,
                  )}
                </li>
              ))}
            </ol>
          );
        }

        if (block.type === "blockquote") {
          return (
            <blockquote
              key={idx}
              className="rounded-r-xl border-l-[3px] border-[#E85D3F] bg-[#E85D3F]/[0.06] px-3 py-2 text-xs leading-relaxed text-[#3F3F46]"
            >
              {block.lines.map((l, lIdx) => (
                <p key={lIdx}>
                  {renderInlineTokens(
                    l,
                    citations,
                    onOpenCitation,
                    `bq-${idx}-${lIdx}`,
                  )}
                </p>
              ))}
            </blockquote>
          );
        }

        if (block.type === "code") {
          return <CodeBlockCard key={idx} lang={block.lang} code={block.code} />;
        }

        if (block.type === "hr") {
          return <hr key={idx} className="border-black/10" />;
        }

        return (
          <p key={idx}>
            {renderInlineTokens(
              block.text,
              citations,
              onOpenCitation,
              `p-${idx}`,
            )}
          </p>
        );
      })}
    </div>
  );
}
