"use client";

import * as React from "react";
import { cn } from "@/lib/utils";
import type { CitationItem } from "@/types/api";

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
  // Match inline code, bold (**...**), italic (*...*), or citations ([1])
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
          className="rounded-md border border-slate-200 bg-slate-100 px-1.5 py-0.5 font-mono text-[12px] text-slate-800"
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
        <strong key={key} className="font-semibold text-slate-900">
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
        <em key={key} className="italic text-slate-800">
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
              "mx-0.5 inline-flex h-5 items-center rounded-md border px-1.5 text-[11px] font-semibold align-baseline transition-colors",
              hasCitation
                ? "cursor-pointer border-indigo-200 bg-indigo-50 text-indigo-700 hover:border-indigo-300 hover:bg-indigo-100"
                : "cursor-default border-slate-200 bg-slate-100 text-slate-500",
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

    // Fenced code block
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

    // Horizontal rule
    if (/^(-{3,}|\*{3,})$/.test(trimmed)) {
      blocks.push({ type: "hr" });
      i += 1;
      continue;
    }

    // Heading
    const headingMatch = trimmed.match(/^(#{1,3})\s+(.+)$/);
    if (headingMatch) {
      const level = Math.min(3, headingMatch[1].length) as 1 | 2 | 3;
      blocks.push({ type: "heading", level, text: headingMatch[2].trim() });
      i += 1;
      continue;
    }

    // Blockquote
    if (trimmed.startsWith("> ")) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith(">")) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ""));
        i += 1;
      }
      blocks.push({ type: "blockquote", lines: quoteLines });
      continue;
    }

    // Unordered list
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

    // Ordered list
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

    // Paragraph: gather until blank line or block starter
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
    <div className="space-y-3 text-[14px] leading-7 text-slate-700">
      {blocks.map((block, idx) => {
        if (block.type === "heading") {
          const Tag =
            block.level === 1 ? "h2" : block.level === 2 ? "h3" : "h4";
          const sizeClass =
            block.level === 1
              ? "text-base font-bold text-slate-900 pt-1"
              : block.level === 2
                ? "text-[15px] font-semibold text-slate-900 pt-1"
                : "text-sm font-semibold text-slate-900 pt-0.5";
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
              className="list-disc space-y-1.5 pl-5 marker:text-indigo-500"
            >
              {block.items.map((item, itemIdx) => (
                <li key={itemIdx} className="pl-1">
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
              className="list-decimal space-y-1.5 pl-5 marker:font-semibold marker:text-indigo-600"
            >
              {block.items.map((item, itemIdx) => (
                <li key={itemIdx} className="pl-1">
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
              className="rounded-r-lg border-l-[3px] border-indigo-400 bg-indigo-50/40 px-3.5 py-2 text-xs leading-relaxed text-slate-700"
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
          return (
            <div
              key={idx}
              className="overflow-hidden rounded-xl border border-slate-200 bg-slate-900 text-slate-100"
            >
              {block.lang ? (
                <div className="border-b border-slate-800 bg-slate-950/60 px-3.5 py-1.5 font-mono text-[10px] uppercase tracking-wider text-slate-400">
                  {block.lang}
                </div>
              ) : null}
              <pre className="overflow-x-auto p-3.5 font-mono text-xs leading-relaxed">
                <code>{block.code}</code>
              </pre>
            </div>
          );
        }

        if (block.type === "hr") {
          return <hr key={idx} className="border-slate-200" />;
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
