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
          className="border border-black bg-[#FFE500]/55 px-1.5 py-0.5 font-mono text-[12px] font-bold text-black"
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
        <strong key={key} className="font-extrabold text-black">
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
        <em key={key} className="italic text-neutral-900">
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
              "mx-0.5 inline-flex h-5 items-center border-2 border-black px-1.5 font-mono text-[11px] font-bold align-baseline transition-all",
              hasCitation
                ? "cursor-pointer bg-[#70E1FF] text-black shadow-[2px_2px_0px_0px_#000] hover:-translate-x-[1px] hover:-translate-y-[1px] hover:bg-[#FFE500]"
                : "cursor-default bg-[#F4F1EA] text-neutral-600",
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
    <div className="space-y-3 text-[15px] leading-relaxed text-neutral-900">
      {blocks.map((block, idx) => {
        if (block.type === "heading") {
          const Tag =
            block.level === 1 ? "h2" : block.level === 2 ? "h3" : "h4";
          const sizeClass =
            block.level === 1
              ? "text-lg font-black tracking-tight text-black pt-1"
              : block.level === 2
                ? "text-base font-black tracking-tight text-black pt-1"
                : "text-[15px] font-extrabold text-black pt-0.5";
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
              className="list-disc space-y-1.5 pl-5 marker:font-black marker:text-black"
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
              className="list-decimal space-y-1.5 pl-5 marker:font-mono marker:font-bold marker:text-black"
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
              className="border-l-4 border-black bg-[#FFF9D6] px-4 py-2.5 text-sm font-medium leading-relaxed text-neutral-900"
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
              className="overflow-hidden border-2 border-black bg-[#0A0A0A] text-[#FFFDF7] shadow-[3px_3px_0px_0px_#000]"
            >
              {block.lang ? (
                <div className="border-b-2 border-black bg-[#FFE500] px-3.5 py-1 font-mono text-[10px] font-bold uppercase tracking-wider text-black">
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
          return <hr key={idx} className="border-t-2 border-black" />;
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
