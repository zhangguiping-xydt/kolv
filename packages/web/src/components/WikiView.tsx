import { useEffect, useRef, useState } from "react";
import { BookOpen, Check, Code2, Edit3, ExternalLink, Eye, FileText, FolderOpen, Link2, Loader2, PanelRight, Quote, Save, X } from "lucide-react";
import { api, type WikiPage } from "../api";
import { localizeCategory, useI18n } from "../i18n";
import { MarkdownContent } from "./MarkdownContent";

export function WikiView({
  vaultId,
  page,
  onNavigate,
  onSave,
}: {
  vaultId: string;
  page: WikiPage | null;
  onNavigate: (slug: string) => void;
  onSave: (slug: string, rawMarkdown: string) => Promise<void>;
}) {
  const { t, locale } = useI18n();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [savedFlash, setSavedFlash] = useState(false);
  const [remoteUpdatePending, setRemoteUpdatePending] = useState(false);
  const [activeCitation, setActiveCitation] = useState<string | null>(null);
  const [railOpen, setRailOpen] = useState(false);
  const [citationPreview, setCitationPreview] = useState<
    Record<
      string,
      {
        loading?: boolean;
        found?: boolean;
        binary?: boolean;
        filePath?: string;
        lines?: Array<{ line: number; text: string; highlight: boolean }>;
      }
    >
  >({});

  const prevSlugRef = useRef<string | null>(null);
  const currentSlugRef = useRef<string | null>(page?.slug ?? null);
  const flashTimerRef = useRef<number | null>(null);
  const citationRefs = useRef<Map<string, HTMLDivElement | null>>(new Map());

  const isDirty = Boolean(page && editing && draft !== page.rawMarkdown);

  useEffect(() => {
    currentSlugRef.current = page?.slug ?? null;
  }, [page?.slug]);

  useEffect(() => {
    const slugChanged = prevSlugRef.current !== (page?.slug ?? null);
    prevSlugRef.current = page?.slug ?? null;

    if (slugChanged) {
      citationRefs.current.clear();
      setEditing(false);
      setDraft(page?.rawMarkdown ?? "");
      setSaveError(null);
      setSavedFlash(false);
      setRemoteUpdatePending(false);
      setActiveCitation(null);
      setCitationPreview({});
      if (flashTimerRef.current !== null) window.clearTimeout(flashTimerRef.current);
      return;
    }

    // Same page updated in background (e.g. Auto-Merge): never wipe an active dirty draft
    if (editing && page && draft !== page.rawMarkdown) {
      setRemoteUpdatePending(true);
    } else {
      setDraft(page?.rawMarkdown ?? "");
      setRemoteUpdatePending(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page?.slug, page?.rawMarkdown]);

  useEffect(() => {
    if (!isDirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [isDirty]);

  useEffect(() => {
    if (!railOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setRailOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [railOpen]);

  useEffect(() => {
    const map = citationRefs.current;
    return () => {
      if (flashTimerRef.current !== null) window.clearTimeout(flashTimerRef.current);
      map.clear();
    };
  }, []);

  if (!page) {
    return (
      <div className="flex h-full flex-col items-center justify-center text-zinc-500">
        <BookOpen className="mb-3 h-10 w-10 opacity-30" />
        <p className="text-sm">{t("selectWikiHint")}</p>
      </div>
    );
  }

  const safeNavigate = (slug: string) => {
    if (isDirty && !window.confirm(t("unsavedLeaveConfirm"))) {
      return;
    }
    onNavigate(slug);
  };

  const handleSelectCitation = (id: string) => {
    setActiveCitation(id);
    setRailOpen(true);
    window.requestAnimationFrame(() => {
      citationRefs.current.get(id)?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    });
  };

  const handleToggleCitationPreview = async (cid: string, source: string, location: string, excerpt?: string) => {
    const existing = citationPreview[cid];
    if (existing && !existing.loading) {
      setCitationPreview((prev) => {
        const next = { ...prev };
        delete next[cid];
        return next;
      });
      return;
    }
    setCitationPreview((prev) => ({ ...prev, [cid]: { loading: true } }));
    try {
      const res = await api.previewCitation(vaultId, { source, location, excerpt });
      setCitationPreview((prev) => ({
        ...prev,
        [cid]: { loading: false, found: res.found, binary: res.binary, filePath: res.filePath, lines: res.lines },
      }));
    } catch {
      setCitationPreview((prev) => ({ ...prev, [cid]: { loading: false, found: false } }));
    }
  };

  const handleSave = async () => {
    const savingSlug = page.slug;
    setSaving(true);
    setSaveError(null);
    try {
      await onSave(savingSlug, draft);
      if (currentSlugRef.current !== savingSlug) return;
      setEditing(false);
      setRemoteUpdatePending(false);
      setSavedFlash(true);
      if (flashTimerRef.current !== null) window.clearTimeout(flashTimerRef.current);
      flashTimerRef.current = window.setTimeout(() => setSavedFlash(false), 1800);
    } catch (err) {
      if (currentSlugRef.current === savingSlug) {
        setSaveError(err instanceof Error ? err.message : String(err));
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="relative flex h-full overflow-hidden">
      {/* Main Markdown Reading / Editing Surface */}
      <div className="flex flex-1 flex-col overflow-hidden">
        {/* Top Metadata Bar */}
        <div className="flex items-center justify-between gap-2 border-b border-white/8 bg-zinc-950/60 px-6 py-3">
          <div className="flex min-w-0 items-center gap-2.5 text-xs text-zinc-400">
            <span className="shrink-0 rounded-md bg-indigo-500/15 px-2 py-0.5 font-medium text-indigo-300">
              {localizeCategory(page.category, locale)}
            </span>
            <span className="truncate font-mono text-zinc-500">wiki/{page.slug}.md</span>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {savedFlash && (
              <span className="flex items-center gap-1 text-xs text-emerald-400">
                <Check className="h-3.5 w-3.5" /> {t("savedCommitted")}
              </span>
            )}
            <button
              type="button"
              onClick={() => setRailOpen((v) => !v)}
              className="flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.03] px-2.5 py-1.5 text-xs text-zinc-300 hover:bg-white/[0.07] xl:hidden"
            >
              <PanelRight className="h-3.5 w-3.5 text-indigo-400" />
              <span>{t("toggleCitationsPanel")}</span>
            </button>
            {editing ? (
              <>
                <button
                  disabled={saving}
                  onClick={() => {
                    setDraft(page.rawMarkdown);
                    setEditing(false);
                    setSaveError(null);
                    setRemoteUpdatePending(false);
                  }}
                  className="rounded-lg border border-white/10 px-3 py-1.5 text-xs text-zinc-400 hover:bg-white/5 disabled:opacity-40"
                >
                  {t("cancel")}
                </button>
                <button
                  onClick={() => void handleSave()}
                  disabled={saving}
                  className="flex items-center gap-1.5 rounded-lg bg-indigo-500 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-400 disabled:opacity-50"
                >
                  <Save className="h-3.5 w-3.5" />
                  {saving ? t("committing") : t("saveAndCommit")}
                </button>
              </>
            ) : (
              <button
                onClick={() => {
                  setDraft(page.rawMarkdown);
                  setSaveError(null);
                  setEditing(true);
                }}
                className="flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-1.5 text-xs text-zinc-300 hover:bg-white/[0.07]"
              >
                <Edit3 className="h-3.5 w-3.5" />
                {t("editMarkdown")}
              </button>
            )}
          </div>
        </div>

        {/* Save error or background remote update banner */}
        {saveError && (
          <div className="border-b border-rose-500/30 bg-rose-500/10 px-6 py-2 text-xs text-rose-300">
            ✕ {saveError}
          </div>
        )}
        {remoteUpdatePending && editing && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-500/30 bg-amber-500/10 px-6 py-2 text-xs text-amber-200">
            <span>⚠ {t("remoteUpdateBanner")}</span>
            <div className="flex items-center gap-2">
              <button
                onClick={() => {
                  setDraft(page.rawMarkdown);
                  setRemoteUpdatePending(false);
                }}
                className="rounded-md border border-amber-400/40 bg-amber-500/20 px-2.5 py-1 text-[11px] font-medium hover:bg-amber-500/30"
              >
                {t("reloadLatest")}
              </button>
              <button
                onClick={() => setRemoteUpdatePending(false)}
                className="rounded-md border border-white/10 px-2.5 py-1 text-[11px] text-zinc-300 hover:bg-white/5"
              >
                {t("keepMyDraft")}
              </button>
            </div>
          </div>
        )}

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
                {page.tags.map((tag, idx) => (
                  <span key={`${tag}-${idx}`} className="rounded-md bg-white/[0.05] px-2 py-0.5 font-mono text-[11px] text-zinc-400">
                    #{tag}
                  </span>
                ))}
              </div>
              {!/^\s*#\s+/.test(page.body) && (
                <h1 className="mb-4 text-2xl font-bold tracking-tight text-white">{page.title}</h1>
              )}
              <MarkdownContent
                markdown={page.body}
                citations={page.citations}
                activeCitationId={activeCitation}
                onNavigate={safeNavigate}
                onSelectCitation={handleSelectCitation}
              />
            </div>
          </div>
        )}
      </div>

      {/* Right Rail: Evidence Citations + Backlinks (visible on xl+, toggleable drawer below xl) */}
      <aside
        className={`${
          railOpen
            ? "absolute inset-y-0 right-0 z-30 flex shadow-2xl shadow-black/70 bg-zinc-950/95 backdrop-blur-xl xl:static xl:shadow-none xl:bg-zinc-950/40"
            : "hidden xl:flex xl:bg-zinc-950/40"
        } w-80 shrink-0 flex-col overflow-y-auto border-l border-white/8 p-4`}
      >
        <div className="mb-3 flex items-center justify-between xl:hidden">
          <span className="text-xs font-semibold text-zinc-200">{t("toggleCitationsPanel")}</span>
          <button
            onClick={() => setRailOpen(false)}
            className="rounded-md p-1 text-zinc-400 hover:bg-white/5 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mb-5">
          <div className="mb-2.5 flex items-center gap-1.5 text-[11px] font-semibold tracking-wider text-zinc-400 uppercase">
            <Quote className="h-3.5 w-3.5 text-indigo-400" />
            {t("sourceCitations")} ({page.citations.length})
          </div>
          {page.citations.length === 0 ? (
            <p className="text-xs text-zinc-600">{t("noCitations")}</p>
          ) : (
            <div className="space-y-2.5">
              {page.citations.map((c, idx) => {
                const isActive = activeCitation === c.id;
                const preview = citationPreview[c.id];
                const externalUrl = /^https?:\/\//i.test(c.location.trim())
                  ? c.location.trim()
                  : /^https?:\/\//i.test(c.source.trim())
                    ? c.source.trim()
                    : null;
                return (
                  <div
                    key={`${c.id}-${idx}`}
                    ref={(el) => {
                      if (el) {
                        citationRefs.current.set(c.id, el);
                      } else if (citationRefs.current.get(c.id) !== null) {
                        citationRefs.current.delete(c.id);
                      }
                    }}
                    onClick={() => setActiveCitation(c.id)}
                    className={`cursor-pointer rounded-xl border p-3 text-xs transition ${
                      isActive
                        ? "border-indigo-500/70 bg-indigo-500/12 ring-1 ring-indigo-500/40"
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
                    <div className="mt-2 flex flex-wrap items-center gap-1.5 pt-1">
                      {externalUrl ? (
                        <a
                          href={externalUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={(e) => e.stopPropagation()}
                          className="inline-flex items-center gap-1 rounded-md border border-indigo-500/30 bg-indigo-500/10 px-2 py-0.5 text-[10px] font-medium text-indigo-300 hover:bg-indigo-500/20"
                        >
                          <ExternalLink className="h-2.5 w-2.5" />
                          {locale === "zh" ? "打开原网页" : "Open URL"}
                        </a>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleToggleCitationPreview(c.id, c.source, c.location, c.excerpt);
                            }}
                            className="inline-flex items-center gap-1 rounded-md border border-white/10 bg-white/[0.04] px-2 py-0.5 text-[10px] font-medium text-zinc-300 hover:border-indigo-500/40 hover:text-white"
                          >
                            {preview?.loading ? (
                              <Loader2 className="h-2.5 w-2.5 animate-spin" />
                            ) : (
                              <Eye className="h-2.5 w-2.5 text-indigo-400" />
                            )}
                            {preview && !preview.loading
                              ? locale === "zh"
                                ? "收起原文"
                                : "Hide source"
                              : locale === "zh"
                                ? "查看原文上下文"
                                : "Peek source"}
                          </button>
                          {preview?.found && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                void api.revealSource(vaultId, { source: c.source, location: c.location }).catch(() => {});
                              }}
                              className="inline-flex items-center gap-1 rounded-md border border-white/10 bg-white/[0.04] px-2 py-0.5 text-[10px] text-zinc-400 hover:text-zinc-200"
                            >
                              <FolderOpen className="h-2.5 w-2.5" />
                              {locale === "zh" ? "定位文件" : "Reveal"}
                            </button>
                          )}
                        </>
                      )}
                    </div>
                    {preview && !preview.loading && (
                      <div
                        onClick={(e) => e.stopPropagation()}
                        className="mt-2 overflow-hidden rounded-lg border border-white/10 bg-black/70"
                      >
                        {preview.found && preview.lines && preview.lines.length > 0 ? (
                          <div className="max-h-44 overflow-auto py-1.5 font-mono text-[10px] leading-4">
                            {preview.lines.map((ln) => (
                              <div
                                key={ln.line}
                                className={`flex gap-2 px-2 py-0.5 ${
                                  ln.highlight ? "bg-indigo-500/25 text-white" : "text-zinc-400"
                                }`}
                              >
                                <span className="w-7 shrink-0 select-none text-right text-zinc-600">{ln.line}</span>
                                <span className="whitespace-pre-wrap break-all">{ln.text || " "}</span>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <div className="px-2.5 py-2 text-[10px] text-zinc-500">
                            {preview.binary
                              ? locale === "zh"
                                ? "二进制文件，可点击「定位文件」在系统中打开。"
                                : "Binary file — click Reveal to open locally."
                              : locale === "zh"
                                ? "未在当前本地工作区找到该原始文件（可能来自演示库或历史会话）。"
                                : "Source file not found in local workspace (may be a demo or archived source)."}
                          </div>
                        )}
                      </div>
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
                  onClick={() => safeNavigate(slug)}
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
                  onClick={() => safeNavigate(slug)}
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
