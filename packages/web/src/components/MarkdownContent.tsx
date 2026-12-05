import React from "react";
import { MermaidDiagram } from "./MermaidDiagram";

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
    if (!line.trim()) {
      i++;
      continue;
    }

    // Fenced code blocks (including ```mermaid interactive diagrams)
    const fenceMatch = line.trim().match(/^```([a-zA-Z0-9_-]*)\s*$/);
    if (fenceMatch) {
      const lang = fenceMatch[1].toLowerCase();
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith("```")) {
        codeLines.push(lines[i]);
        i++;
      }
      if (i < lines.length) i++; // consume closing ```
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

    // Callout / blockquote
    if (line.startsWith(">")) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].startsWith(">")) {
        quoteLines.push(lines[i].replace(/^>\s?/, ""));
        i++;
      }
      const isWarn = quoteLines[0]?.includes("[!WARNING]");
      const clean = quoteLines.filter((l) => !/^\[!(NOTE|WARNING|TIP|IMPORTANT)\]/i.test(l.trim()));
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

    // Structured citation list items: - [^1] Source | Location | "Quote"
    if (/^[-*]\s+\[\^[^\]]+\]\s+[^|]+\|/.test(line.trim())) {
      const citRows: Array<{ id: string; source: string; location: string; quote: string }> = [];
      while (i < lines.length && /^[-*]\s+\[\^[^\]]+\]\s+/.test(lines[i].trim())) {
        const m = lines[i]
          .trim()
          .match(/^[-*]\s+\[\^?([^\]]+)\]\s+([^|]+?)(?:\s*\|\s*([^|]+?))?(?:\s*\|\s*(.+))?$/);
        if (m) {
          citRows.push({
            id: m[1].trim(),
            source: m[2].trim(),
            location: (m[3] ?? "").trim(),
            quote: (m[4] ?? "").trim().replace(/^["']|["']$/g, ""),
          });
        }
        i++;
      }
      blocks.push(
        <div key={`cit-${i}`} className="my-3 space-y-2">
          {citRows.map((c) => (
            <div
              key={c.id}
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

    // Standard bullet / numbered lists
    if (/^(\s*[-*]|\s*\d+\.)\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^(\s*[-*]|\s*\d+\.)\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^(\s*[-*]|\s*\d+\.)\s+/, ""));
        i++;
      }
      blocks.push(
        <ul key={`ul-${i}`} className={`my-2.5 space-y-2 pl-4 leading-relaxed text-zinc-300 ${compact ? "text-xs" : "text-sm"}`}>
          {items.map((item, idx) => (
            <li key={idx} className="list-disc marker:text-indigo-400">
              {renderInline(item, onNavigate, onSelectCitation)}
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
  onSelectCitation?: (id: string) => void
): React.ReactNode[] {
  const tokenRegex = /(\[\[[^\]]+\]\]|\[\^[^\]]+\]|`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*)/g;
  const parts = text.split(tokenRegex);

  return parts.map((part, idx) => {
    if (part.startsWith("[[") && part.endsWith("]]")) {
      const inner = part.slice(2, -2);
      const [rawTarget, alias] = inner.split("|");
      const slug = rawTarget.trim().toLowerCase().replace(/\s+/g, "-");
      return (
        <button
          key={idx}
          onClick={() => onNavigate(slug)}
          className="mx-0.5 inline-flex items-center rounded-md border border-indigo-500/30 bg-indigo-500/12 px-1.5 py-0.5 font-mono text-[11px] leading-none text-indigo-300 transition hover:bg-indigo-500/25"
        >
          {alias || rawTarget}
        </button>
      );
    }
    if (part.startsWith("[^") && part.endsWith("]")) {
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
    if (part.startsWith("`") && part.endsWith("`")) {
      return (
        <code key={idx} className="rounded bg-white/8 px-1.5 py-0.5 text-[11px] text-zinc-200">
          {part.slice(1, -1)}
        </code>
      );
    }
    if (part.startsWith("**") && part.endsWith("**")) {
      const inner = part.slice(2, -2);
      return (
        <strong key={idx} className="font-semibold text-white">
          {renderInline(inner, onNavigate, onSelectCitation)}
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
