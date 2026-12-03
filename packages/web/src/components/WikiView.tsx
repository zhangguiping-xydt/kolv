import { useEffect, useState } from "react";
import { BookOpen, Check, Code2, Edit3, FileText, Link2, Quote, Save } from "lucide-react";
import type { WikiPage } from "../api";

export function WikiView({
  page,
  onNavigate,
  onSave,
}: {
  page: WikiPage | null;
  onNavigate: (slug: string) => void;
  onSave: (slug: string, rawMarkdown: string) => Promise<void>;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const [savedFlash, setSavedFlash] = useState(false);
  const [activeCitation, setActiveCitation] = useState<string | null>(null);

  useEffect(() => {
    setEditing(false);
    setDraft(page?.rawMarkdown ?? "");
    setActiveCitation(null);
  }, [page?.slug, page?.rawMarkdown]);

  if (!page) {
    return (
      <div className="flex h-full flex-col items-center justify-center text-zinc-500">
        <BookOpen className="mb-3 h-10 w-10 opacity-30" />
        <p className="text-sm">Select a compiled wiki entry from the sidebar or knowledge graph.</p>
      </div>
    );
  }

  const handleSave = async () => {
    setSaving(true);
    try {
      await onSave(page.slug, draft);
      setEditing(false);
      setSavedFlash(true);
      setTimeout(() => setSavedFlash(false), 1800);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex h-full overflow-hidden">
      {/* Main Markdown Reading / Editing Surface */}
      <div className="flex flex-1 flex-col overflow-hidden">
        {/* Top Metadata Bar */}
        <div className="flex items-center justify-between border-b border-white/8 bg-zinc-950/60 px-6 py-3">
          <div className="flex items-center gap-2.5 text-xs text-zinc-400">
            <span className="rounded-md bg-indigo-500/15 px-2 py-0.5 font-medium text-indigo-300">
              {page.category}
            </span>
            <span className="font-mono text-zinc-500">wiki/{page.slug}.md</span>
          </div>

          <div className="flex items-center gap-2">
            {savedFlash && (
              <span className="flex items-center gap-1 text-xs text-emerald-400">
                <Check className="h-3.5 w-3.5" /> Saved &amp; Git committed
              </span>
            )}
            {editing ? (
              <>
                <button
                  onClick={() => {
                    setDraft(page.rawMarkdown);
                    setEditing(false);
                  }}
                  className="rounded-lg border border-white/10 px-3 py-1.5 text-xs text-zinc-400 hover:bg-white/5"
                >
                  Cancel
                </button>
                <button
                  onClick={handleSave}
                  disabled={saving}
                  className="flex items-center gap-1.5 rounded-lg bg-indigo-500 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-400 disabled:opacity-50"
                >
                  <Save className="h-3.5 w-3.5" />
                  {saving ? "Committing..." : "Save & Git Commit"}
                </button>
              </>
            ) : (
              <button
                onClick={() => setEditing(true)}
                className="flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-1.5 text-xs text-zinc-300 hover:bg-white/[0.07]"
              >
                <Edit3 className="h-3.5 w-3.5" />
                Edit Markdown
              </button>
            )}
          </div>
        </div>

        {/* Content Area */}
        {editing ? (
          <div className="flex-1 overflow-hidden p-6">
            <textarea
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              spellCheck={false}
              className="h-full w-full resize-none rounded-xl border border-white/10 bg-zinc-950 p-4 font-mono text-xs leading-6 text-zinc-200 focus:border-indigo-500/60 focus:outline-none"
            />
          </div>
        ) : (
          <div className="flex-1 overflow-y-auto px-8 py-7">
            <div className="mx-auto max-w-3xl">
              <div className="mb-4 flex flex-wrap gap-1.5">
                {page.tags.map((t) => (
                  <span key={t} className="rounded-md bg-white/[0.05] px-2 py-0.5 font-mono text-[11px] text-zinc-400">
                    #{t}
                  </span>
                ))}
              </div>
              <MarkdownRenderer
                markdown={page.body}
                onNavigate={onNavigate}
                onSelectCitation={(id) => setActiveCitation(id)}
              />
            </div>
          </div>
        )}
      </div>

      {/* Right Rail: Evidence Citations + Backlinks */}
      <aside className="hidden w-80 shrink-0 flex-col overflow-y-auto border-l border-white/8 bg-zinc-950/40 p-4 xl:flex">
        <div className="mb-5">
          <div className="mb-2.5 flex items-center gap-1.5 text-[11px] font-semibold tracking-wider text-zinc-400 uppercase">
            <Quote className="h-3.5 w-3.5 text-indigo-400" />
            Source Citations ({page.citations.length})
          </div>
          {page.citations.length === 0 ? (
            <p className="text-xs text-zinc-600">No structured citations attached yet.</p>
          ) : (
            <div className="space-y-2.5">
              {page.citations.map((c) => {
                const isActive = activeCitation === c.id;
                return (
                  <div
                    key={c.id}
                    onClick={() => setActiveCitation(c.id)}
                    className={`cursor-pointer rounded-xl border p-3 text-xs transition ${
                      isActive
                        ? "border-indigo-500/60 bg-indigo-500/10"
                        : "border-white/8 bg-white/[0.02] hover:border-white/15"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[11px] font-semibold text-indigo-300">[^{c.id}]</span>
                      <span className="truncate font-mono text-[10px] text-zinc-500">{c.location}</span>
                    </div>
                    <div className="mt-1 font-medium text-zinc-200">{c.source}</div>
                    {c.excerpt && (
                      <p className="mt-1.5 border-l-2 border-indigo-500/40 pl-2 text-[11px] leading-relaxed text-zinc-400 italic">
                        “{c.excerpt}”
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="mb-5">
          <div className="mb-2.5 flex items-center gap-1.5 text-[11px] font-semibold tracking-wider text-zinc-400 uppercase">
            <Link2 className="h-3.5 w-3.5 text-emerald-400" />
            Outgoing Links ({page.links.length})
          </div>
          <div className="flex flex-wrap gap-1.5">
            {page.links.length === 0 ? (
              <span className="text-xs text-zinc-600">None</span>
            ) : (
              page.links.map((slug) => (
                <button
                  key={slug}
                  onClick={() => onNavigate(slug)}
                  className="rounded-lg border border-white/8 bg-white/[0.03] px-2 py-1 font-mono text-[11px] text-indigo-300 hover:border-indigo-500/40 hover:bg-indigo-500/10"
                >
                  [[{slug}]]
                </button>
              ))
            )}
          </div>
        </div>

        <div>
          <div className="mb-2.5 flex items-center gap-1.5 text-[11px] font-semibold tracking-wider text-zinc-400 uppercase">
            <FileText className="h-3.5 w-3.5 text-amber-400" />
            Backlinks ({page.backlinks.length})
          </div>
          <div className="flex flex-wrap gap-1.5">
            {page.backlinks.length === 0 ? (
              <span className="text-xs text-zinc-600">No incoming links yet</span>
            ) : (
              page.backlinks.map((slug) => (
                <button
                  key={slug}
                  onClick={() => onNavigate(slug)}
                  className="rounded-lg border border-white/8 bg-white/[0.03] px-2 py-1 font-mono text-[11px] text-zinc-300 hover:border-amber-500/40 hover:bg-amber-500/10"
                >
                  ← {slug}
                </button>
              ))
            )}
          </div>
        </div>

        <div className="mt-6 border-t border-white/8 pt-4">
          <div className="flex items-center gap-1.5 text-[11px] text-zinc-500">
            <Code2 className="h-3.5 w-3.5" />
            Obsidian-compatible plain Markdown
          </div>
        </div>
      </aside>
    </div>
  );
}

function MarkdownRenderer({
  markdown,
  onNavigate,
  onSelectCitation,
}: {
  markdown: string;
  onNavigate: (slug: string) => void;
  onSelectCitation: (id: string) => void;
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
          className={`my-4 rounded-xl border px-4 py-3 text-sm leading-relaxed ${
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
        <h1 key={`h1-${i}`} className="mb-4 text-2xl font-bold tracking-tight text-white">
          {renderInline(line.slice(2), onNavigate, onSelectCitation)}
        </h1>
      );
      i++;
      continue;
    }
    if (line.startsWith("## ")) {
      blocks.push(
        <h2 key={`h2-${i}`} className="mt-7 mb-3 border-b border-white/8 pb-2 text-base font-semibold text-zinc-100">
          {renderInline(line.slice(3), onNavigate, onSelectCitation)}
        </h2>
      );
      i++;
      continue;
    }
    if (line.startsWith("### ")) {
      blocks.push(
        <h3 key={`h3-${i}`} className="mt-5 mb-2 text-sm font-semibold text-zinc-200">
          {renderInline(line.slice(4), onNavigate, onSelectCitation)}
        </h3>
      );
      i++;
      continue;
    }

    // Unordered or ordered lists
    if (/^(\s*[-*]|\s*\d+\.)\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^(\s*[-*]|\s*\d+\.)\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^(\s*[-*]|\s*\d+\.)\s+/, ""));
        i++;
      }
      blocks.push(
        <ul key={`ul-${i}`} className="my-3 space-y-2 pl-4 text-sm leading-relaxed text-zinc-300">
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
      <p key={`p-${i}`} className="my-3 text-sm leading-7 text-zinc-300">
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
  onSelectCitation: (id: string) => void
): React.ReactNode[] {
  const tokenRegex = /(\[\[[^\]]+\]\]|\[\^[^\]]+\]|`[^`]+`|\*\*[^*]+\*\*)/g;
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
          className="mx-0.5 inline-flex items-center rounded-md border border-indigo-500/30 bg-indigo-500/12 px-1.5 py-0.5 font-mono text-xs text-indigo-300 transition hover:bg-indigo-500/25"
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
          onClick={() => onSelectCitation(cid)}
          className="mx-0.5 inline-flex items-center rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-300 hover:bg-emerald-500/25"
        >
          ^{cid}
        </button>
      );
    }
    if (part.startsWith("`") && part.endsWith("`")) {
      return (
        <code key={idx} className="rounded bg-white/8 px-1.5 py-0.5 text-xs text-zinc-200">
          {part.slice(1, -1)}
        </code>
      );
    }
    if (part.startsWith("**") && part.endsWith("**")) {
      return (
        <strong key={idx} className="font-semibold text-white">
          {part.slice(2, -2)}
        </strong>
      );
    }
    return <span key={idx}>{part}</span>;
  });
}
