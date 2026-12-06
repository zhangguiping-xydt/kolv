import React from "react";
import { MermaidDiagram } from "./MermaidDiagram";

function normalizeWikiSlug(raw: string): string {
  return raw
    .split("#")[0]
    .normalize("NFC")
    .trim()
    .toLowerCase()
    .replace(/\.md$/i, "")
    .replace(/[^\p{L}\p{N}\s_-]+/gu, "")
    .replace(/[\s_]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
}

export function MarkdownContent({
  markdown,
  onNavigate,
  onSelectCitation,
  compact = false,
}: {
  markdown: string;
  onNavigate: (slug: string) => void;
  onSelectCitation?: (id: string) => void;
  compact?: boolean;
}) {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const blocks: React.ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();
    if (!trimmed) {
      i++;
      continue;
    }

    // Hide internal Markdown HTML comments (e.g. <!-- kolv-metrics: ... -->)
    if (trimmed.startsWith("<!--")) {
      if (trimmed.includes("-->")) {
        i++;
        continue;
      }
      i++;
      while (i < lines.length && !lines[i].includes("-->")) i++;
      if (i < lines.length) i++;
      continue;
    }

    // Horizontal rule (---, ***, ___)
    if (/^(?:-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      blocks.push(<hr key={`hr-${i}`} className="my-5 border-white/10" />);
      i++;
      continue;
    }

    // Standard CommonMark fenced code blocks (``` or ~~~, any length >= 3, any info string like c++, ts title="...")
    const fenceMatch = trimmed.match(/^(`{3,}|~{3,})(.*)$/);
    if (fenceMatch) {
      const fenceChar = fenceMatch[1][0];
      const fenceLen = fenceMatch[1].length;
      const infoToken = fenceMatch[2].trim().split(/\s+/)[0] || "";
      const lang = infoToken.toLowerCase();
      const codeLines: string[] = [];
      i++;
      while (i < lines.length) {
        const closeTrimmed = lines[i].trim();
        const closeRe = fenceChar === "`" ? /^(`{3,})$/ : /^(~{3,})$/;
        const closeMatch = closeTrimmed.match(closeRe);
        if (closeMatch && closeMatch[1].length >= fenceLen) {
          i++; // consume closing fence
          break;
        }
        codeLines.push(lines[i]);
        i++;
      }
      const codeStr = codeLines.join("\n");

      if (lang === "mermaid") {
        blocks.push(<MermaidDiagram key={`mermaid-${i}`} code={codeStr} />);
      } else {
        blocks.push(
          <div
            key={`code-${i}`}
            className="my-4 overflow-hidden rounded-xl border border-white/10 bg-[#0b0b10]"
          >
            {lang && (
              <div className="border-b border-white/8 bg-white/[0.025] px-3.5 py-1.5 font-mono text-[10px] uppercase tracking-wider text-zinc-400">
                {lang}
              </div>
            )}
            <pre className="overflow-x-auto p-3.5 font-mono text-xs leading-6 text-zinc-200">{codeStr}</pre>
          </div>
        );
      }
      continue;
    }

    // Callout / blockquote (preserves text on the directive line)
    if (line.startsWith(">")) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].startsWith(">")) {
        quoteLines.push(lines[i].replace(/^>\s?/, ""));
        i++;
      }
      const isWarn = /\[!WARNING\]/i.test(quoteLines[0] ?? "");
      const clean = quoteLines
        .map((l) => l.replace(/^\s*\[!(NOTE|WARNING|TIP|IMPORTANT)\]\s*/i, ""))
        .filter((l) => l.trim().length > 0);
      blocks.push(
        <div
          key={`q-${i}`}
          className={`my-3 rounded-xl border px-3.5 py-2.5 leading-relaxed ${compact ? "text-xs" : "text-sm"} ${
            isWarn
              ? "border-amber-500/35 bg-amber-500/10 text-amber-200"
              : "border-indigo-500/30 bg-indigo-500/10 text-zinc-200"
          }`}
        >
          {clean.map((l, idx) => (
            <p key={idx}>{renderInline(l, onNavigate, onSelectCitation)}</p>
          ))}
        </div>
      );
      continue;
    }

    if (line.startsWith("# ")) {
      blocks.push(
        <h1 key={`h1-${i}`} className={`${compact ? "mb-2 text-base" : "mb-4 text-2xl"} font-bold tracking-tight text-white`}>
          {renderInline(line.slice(2), onNavigate, onSelectCitation)}
        </h1>
      );
      i++;
      continue;
    }
    if (line.startsWith("## ")) {
      blocks.push(
        <h2
          key={`h2-${i}`}
          className={`${compact ? "mt-4 mb-2 text-xs" : "mt-7 mb-3 text-base"} border-b border-white/8 pb-1.5 font-semibold text-zinc-100`}
        >
          {renderInline(line.slice(3), onNavigate, onSelectCitation)}
        </h2>
      );
      i++;
      continue;
    }
    if (line.startsWith("### ")) {
      blocks.push(
        <h3 key={`h3-${i}`} className={`${compact ? "mt-3 mb-1.5 text-xs" : "mt-5 mb-2 text-sm"} font-semibold text-zinc-200`}>
          {renderInline(line.slice(4), onNavigate, onSelectCitation)}
        </h3>
      );
      i++;
      continue;
    }

    // Structured citation list items: - [^1] Source | Location | "Quote" (linear O(N) split)
    if (/^[-*]\s+\[\^[^\]]+\]\s+/.test(trimmed) && trimmed.includes("|")) {
      const citRows: Array<{ id: string; source: string; location: string; quote: string }> = [];
      while (i < lines.length && /^[-*]\s+\[\^[^\]]+\]\s+/.test(lines[i].trim())) {
        const prefix = lines[i].trim().match(/^[-*]\s+\[\^?([^\]]+)\]\s+(.+)$/);
        if (prefix) {
          const parts = prefix[2].split("|").map((p) => p.trim());
          citRows.push({
            id: prefix[1].trim(),
            source: parts[0] ?? "",
            location: parts[1] ?? "",
            quote: parts.slice(2).join(" | ").trim().replace(/^["']|["']$/g, ""),
          });
        }
        i++;
      }
      blocks.push(
        <div key={`cit-${i}`} className="my-3 space-y-2">
          {citRows.map((c, idx) => (
            <div
              key={`${c.id}-${idx}`}
              onClick={() => onSelectCitation?.(c.id)}
              className="cursor-pointer rounded-xl border border-white/8 bg-white/[0.025] px-3.5 py-2.5 text-xs transition hover:border-indigo-500/40"
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-300">
                  [^{c.id}]
                </span>
                <span className="font-medium text-zinc-100">{c.source}</span>
                {c.location && (
                  <span className="rounded bg-white/5 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400">
                    {c.location}
                  </span>
                )}
              </div>
              {c.quote && (
                <p className="mt-1.5 border-l-2 border-indigo-500/40 pl-2.5 text-[11px] leading-relaxed text-zinc-400 italic">
                  “{c.quote}”
                </p>
              )}
            </div>
          ))}
        </div>
      );
      continue;
    }

    // Ordered lists (preserve numbering)
    if (/^\s*\d+\.\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*\d+\.\s+/, ""));
        i++;
      }
      blocks.push(
        <ol key={`ol-${i}`} className={`my-2.5 space-y-2 pl-5 list-decimal leading-relaxed text-zinc-300 ${compact ? "text-xs" : "text-sm"}`}>
          {items.map((item, idx) => (
            <li key={idx} className="marker:text-indigo-400">
              {renderInline(item, onNavigate, onSelectCitation)}
            </li>
          ))}
        </ol>
      );
      continue;
    }

    // Unordered bullet lists (preserve nested indentation for sub-bullets)
    if (/^\s*[-*]\s+/.test(line)) {
      const items: Array<{ text: string; nested: boolean }> = [];
      while (i < lines.length && /^\s*[-*]\s+/.test(lines[i])) {
        const m = lines[i].match(/^(\s*)[-*]\s+(.*)$/);
        if (m) {
          items.push({ text: m[2], nested: m[1].length >= 2 });
        }
        i++;
      }
      blocks.push(
        <ul key={`ul-${i}`} className={`my-2.5 space-y-2 pl-4 list-disc leading-relaxed text-zinc-300 ${compact ? "text-xs" : "text-sm"}`}>
          {items.map((item, idx) => (
            <li
              key={idx}
              className={item.nested ? "ml-5 list-[circle] text-zinc-300/90 marker:text-zinc-500" : "marker:text-indigo-400"}
            >
              {renderInline(item.text, onNavigate, onSelectCitation)}
            </li>
          ))}
        </ul>
      );
      continue;
    }

    blocks.push(
      <p key={`p-${i}`} className={`${compact ? "my-2 text-xs leading-6" : "my-3 text-sm leading-7"} text-zinc-300`}>
        {renderInline(line, onNavigate, onSelectCitation)}
      </p>
    );
    i++;
  }

  return <div>{blocks}</div>;
}

function renderInline(
  text: string,
  onNavigate: (slug: string) => void,
  onSelectCitation?: (id: string) => void,
  depth = 0
): React.ReactNode[] {
  // Match embeds (![[...]]), wikilinks ([[...]]), citations ([^...]), safe http(s) markdown links, inline code, bold, italic
  const tokenRegex = /(!\[\[[^\]\r\n]+\]\]|\[\[[^\]\r\n]+\]\]|\[\^[^\]\r\n]+\]|\[[^\]\r\n]+\]\(https?:\/\/[^\s)\r\n]+\)|`[^`\r\n]+`|\*\*(?:[^*\r\n]|\*(?!\*))+\*\*|\*[^*\r\n]+\*)/g;
  const parts = text.split(tokenRegex);

  return parts.map((part, idx) => {
    if (!part) return null;
    // Obsidian embeds ![[file]] rendered as subtle pill rather than broken page button
    if (part.startsWith("![[") && part.endsWith("]]")) {
      return (
        <span key={idx} className="mx-0.5 rounded bg-white/5 px-1.5 py-0.5 font-mono text-[11px] text-zinc-400">
          {part.slice(3, -2)}
        </span>
      );
    }
    if (part.startsWith("[[") && part.endsWith("]]") && part.length > 4) {
      const inner = part.slice(2, -2);
      const pipeIdx = inner.indexOf("|");
      const rawTarget = pipeIdx === -1 ? inner : inner.slice(0, pipeIdx);
      const alias = pipeIdx === -1 ? "" : inner.slice(pipeIdx + 1).trim();
      const slug = normalizeWikiSlug(rawTarget);
      if (!slug) return <span key={idx}>{part}</span>;
      return (
        <button
          key={idx}
          onClick={() => onNavigate(slug)}
          className="mx-0.5 inline-flex items-center rounded-md border border-indigo-500/30 bg-indigo-500/12 px-1.5 py-0.5 font-mono text-[11px] leading-none text-indigo-300 transition hover:bg-indigo-500/25"
        >
          {alias || rawTarget.trim()}
        </button>
      );
    }
    if (part.startsWith("[^") && part.endsWith("]") && part.length > 3) {
      const cid = part.slice(2, -1);
      return (
        <button
          key={idx}
          onClick={() => onSelectCitation?.(cid)}
          className="mx-0.5 inline-flex align-super rounded bg-emerald-500/18 px-1 py-0 font-mono text-[10px] leading-tight font-semibold text-emerald-300 hover:bg-emerald-500/30"
        >
          ^{cid}
        </button>
      );
    }
    if (part.startsWith("[") && part.endsWith(")") && part.includes("](")) {
      const linkMatch = part.match(/^\[([^\]\r\n]+)\]\((https?:\/\/[^\s)\r\n]+)\)$/);
      if (linkMatch) {
        try {
          const parsedUrl = new URL(linkMatch[2]);
          if (parsedUrl.protocol === "http:" || parsedUrl.protocol === "https:") {
            return (
              <a
                key={idx}
                href={parsedUrl.toString()}
                target="_blank"
                rel="noopener noreferrer"
                className="text-indigo-300 underline decoration-indigo-400/50 underline-offset-2 transition hover:text-indigo-200"
              >
                {linkMatch[1]}
              </a>
            );
          }
        } catch {
          // fall through to plain text
        }
      }
    }
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
      return (
        <code key={idx} className="rounded bg-white/8 px-1.5 py-0.5 text-[11px] text-zinc-200">
          {part.slice(1, -1)}
        </code>
      );
    }
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4 && depth < 3) {
      const inner = part.slice(2, -2);
      return (
        <strong key={idx} className="font-semibold text-white">
          {renderInline(inner, onNavigate, onSelectCitation, depth + 1)}
        </strong>
      );
    }
    if (part.startsWith("*") && part.endsWith("*") && part.length > 2) {
      return (
        <em key={idx} className="text-zinc-400 italic">
          {part.slice(1, -1)}
        </em>
      );
    }
    return <span key={idx}>{part}</span>;
  });
}
