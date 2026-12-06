import { useEffect, useMemo, useRef, useState } from "react";
import {
  BookOpen,
  Cpu,
  GitPullRequest,
  Globe,
  Languages,
  Network,
  Plug,
  Search,
  Settings2,
  Sparkles,
} from "lucide-react";
import type { PageListItem } from "../api";
import { useI18n } from "../i18n";

interface PaletteItem {
  id: string;
  section: "url" | "pages" | "actions";
  label: string;
  sublabel?: string;
  icon: React.ComponentType<{ className?: string }>;
  onSelect: () => void;
}

function isValidHttpUrl(raw: string): boolean {
  if (!raw || /\s/.test(raw)) return false;
  try {
    const parsed = new URL(raw);
    return (parsed.protocol === "http:" || parsed.protocol === "https:") && Boolean(parsed.hostname);
  } catch {
    return false;
  }
}

export function CommandPalette({
  pages,
  onOpenPage,
  onNavigateTab,
  onCompileUrl,
  onOpenMcp,
  onOpenSettings,
  onToggleLocale,
  onClose,
}: {
  pages: PageListItem[];
  onOpenPage: (slug: string) => void;
  onNavigateTab: (tab: "graph" | "wiki" | "inbox" | "compile") => void;
  onCompileUrl: (url: string) => void;
  onOpenMcp: () => void;
  onOpenSettings: () => void;
  onToggleLocale: () => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const lastNavWasKeyboardRef = useRef(false);

  useEffect(() => {
    const prevFocus = document.activeElement as HTMLElement | null;
    inputRef.current?.focus();
    const onGlobalKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onGlobalKey);
    return () => {
      window.removeEventListener("keydown", onGlobalKey);
      prevFocus?.focus?.();
    };
  }, [onClose]);

  const items = useMemo<PaletteItem[]>(() => {
    const q = query.trim();
    const lower = q.toLowerCase();
    const list: PaletteItem[] = [];

    if (isValidHttpUrl(q)) {
      list.push({
        id: "compile-url",
        section: "url",
        label: `${t("cmdkCompileUrl")}: ${q}`,
        sublabel: "GitHub PR / YouTube / Bilibili / Web Article",
        icon: Globe,
        onSelect: () => {
          onCompileUrl(q);
          onClose();
        },
      });
    }

    const matchedPages = pages
      .filter(
        (p) =>
          !lower ||
          p.title.toLowerCase().includes(lower) ||
          p.slug.toLowerCase().includes(lower) ||
          p.summary.toLowerCase().includes(lower) ||
          p.tags.some((tag) => tag.toLowerCase().includes(lower))
      )
      .slice(0, 6);

    for (const p of matchedPages) {
      list.push({
        id: `page-${p.slug}`,
        section: "pages",
        label: p.title,
        sublabel: `${p.category} · wiki/${p.slug}.md`,
        icon: BookOpen,
        onSelect: () => {
          onOpenPage(p.slug);
          onClose();
        },
      });
    }

    const actions: PaletteItem[] = [
      {
        id: "act-graph",
        section: "actions",
        label: t("navGraph"),
        icon: Network,
        onSelect: () => {
          onNavigateTab("graph");
          onClose();
        },
      },
      {
        id: "act-wiki",
        section: "actions",
        label: t("navWiki"),
        icon: BookOpen,
        onSelect: () => {
          onNavigateTab("wiki");
          onClose();
        },
      },
      {
        id: "act-inbox",
        section: "actions",
        label: t("navInbox"),
        icon: GitPullRequest,
        onSelect: () => {
          onNavigateTab("inbox");
          onClose();
        },
      },
      {
        id: "act-compile",
        section: "actions",
        label: t("navCompile"),
        icon: Cpu,
        onSelect: () => {
          onNavigateTab("compile");
          onClose();
        },
      },
      {
        id: "act-mcp",
        section: "actions",
        label: t("mcpConnect"),
        icon: Plug,
        onSelect: () => {
          onOpenMcp();
          onClose();
        },
      },
      {
        id: "act-settings",
        section: "actions",
        label: t("systemSettings"),
        icon: Settings2,
        onSelect: () => {
          onOpenSettings();
          onClose();
        },
      },
      {
        id: "act-lang",
        section: "actions",
        label: "Switch Language / 切换中英文",
        icon: Languages,
        onSelect: () => {
          onToggleLocale();
          onClose();
        },
      },
    ];

    for (const a of actions) {
      if (!lower || a.label.toLowerCase().includes(lower)) {
        list.push(a);
      }
    }

    return list;
  }, [query, pages, t, onOpenPage, onNavigateTab, onCompileUrl, onOpenMcp, onOpenSettings, onToggleLocale, onClose]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    setActiveIndex((i) => (items.length === 0 ? 0 : Math.min(i, items.length - 1)));
  }, [items.length]);

  useEffect(() => {
    if (lastNavWasKeyboardRef.current) {
      itemRefs.current[activeIndex]?.scrollIntoView({ block: "nearest" });
      lastNavWasKeyboardRef.current = false;
    }
  }, [activeIndex]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    // Do not intercept Enter/Escape while Chinese/CJK IME composition is active
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    if (e.key === "Escape") {
      e.preventDefault();
      onClose();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      if (items.length === 0) return;
      lastNavWasKeyboardRef.current = true;
      setActiveIndex((i) => Math.min(items.length - 1, i + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (items.length === 0) return;
      lastNavWasKeyboardRef.current = true;
      setActiveIndex((i) => Math.max(0, i - 1));
    } else if (e.key === "Enter" && items[activeIndex]) {
      e.preventDefault();
      items[activeIndex].onSelect();
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t("cmdkTrigger")}
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/70 px-4 pt-[12vh] backdrop-blur-sm"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        onKeyDown={onKeyDown}
        className="w-full max-w-xl overflow-hidden rounded-2xl border border-white/15 bg-zinc-950/95 shadow-2xl shadow-black/60 backdrop-blur-xl"
      >
        <div className="flex items-center gap-3 border-b border-white/8 px-4 py-3.5">
          <Search className="h-4 w-4 text-indigo-400" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("cmdkPlaceholder")}
            className="flex-1 bg-transparent text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none"
          />
          <kbd className="rounded border border-white/10 bg-white/5 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400">
            ESC
          </kbd>
        </div>

        <div className="max-h-80 overflow-y-auto p-2">
          {items.length === 0 ? (
            <div className="py-10 text-center text-xs text-zinc-500">{t("cmdkNoResults")}</div>
          ) : (
            items.map((item, idx) => {
              const Icon = item.icon;
              const isSelected = idx === activeIndex;
              return (
                <button
                  key={item.id}
                  ref={(el) => {
                    itemRefs.current[idx] = el;
                  }}
                  onMouseMove={() => {
                    if (activeIndex !== idx) setActiveIndex(idx);
                  }}
                  onClick={item.onSelect}
                  className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-xs transition ${
                    isSelected ? "bg-indigo-500/20 text-white" : "text-zinc-300 hover:bg-white/[0.04]"
                  }`}
                >
                  <Icon className={`h-4 w-4 shrink-0 ${isSelected ? "text-indigo-300" : "text-zinc-500"}`} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium">{item.label}</div>
                    {item.sublabel && <div className="truncate font-mono text-[10px] text-zinc-500">{item.sublabel}</div>}
                  </div>
                  {item.section === "url" && <Sparkles className="h-3.5 w-3.5 text-emerald-400" />}
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
