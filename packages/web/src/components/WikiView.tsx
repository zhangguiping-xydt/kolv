import { useEffect, useState } from "react";
import { BookOpen, Check, Code2, Edit3, FileText, Link2, Quote, Save } from "lucide-react";
import type { WikiPage } from "../api";
import { useI18n } from "../i18n";
import { MarkdownContent } from "./MarkdownContent";

export function WikiView({
  page,
  onNavigate,
  onSave,
}: {
  page: WikiPage | null;
  onNavigate: (slug: string) => void;
  onSave: (slug: string, rawMarkdown: string) => Promise<void>;
}) {
  const { t } = useI18n();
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
        <p className="text-sm">{t("selectWikiHint")}</p>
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
                <Check className="h-3.5 w-3.5" /> {t("savedCommitted")}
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
                  {t("cancel")}
                </button>
                <button
                  onClick={handleSave}
                  disabled={saving}
                  className="flex items-center gap-1.5 rounded-lg bg-indigo-500 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-400 disabled:opacity-50"
                >
                  <Save className="h-3.5 w-3.5" />
                  {saving ? t("committing") : t("saveAndCommit")}
                </button>
              </>
            ) : (
              <button
                onClick={() => setEditing(true)}
                className="flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-1.5 text-xs text-zinc-300 hover:bg-white/[0.07]"
              >
                <Edit3 className="h-3.5 w-3.5" />
                {t("editMarkdown")}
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
                {page.tags.map((tag) => (
                  <span key={tag} className="rounded-md bg-white/[0.05] px-2 py-0.5 font-mono text-[11px] text-zinc-400">
                    #{tag}
                  </span>
                ))}
              </div>
              <MarkdownContent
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
            {t("sourceCitations")} ({page.citations.length})
          </div>
          {page.citations.length === 0 ? (
            <p className="text-xs text-zinc-600">{t("noCitations")}</p>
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
            {t("outgoingLinks")} ({page.links.length})
          </div>
          <div className="flex flex-wrap gap-1.5">
            {page.links.length === 0 ? (
              <span className="text-xs text-zinc-600">{t("none")}</span>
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
            {t("backlinks")} ({page.backlinks.length})
          </div>
          <div className="flex flex-wrap gap-1.5">
            {page.backlinks.length === 0 ? (
              <span className="text-xs text-zinc-600">{t("noBacklinks")}</span>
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
            {t("obsidianCompat")}
          </div>
        </div>
      </aside>
    </div>
  );
}
