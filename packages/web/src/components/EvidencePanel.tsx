import { useEffect, useState } from "react";
import { BookOpenCheck, ChevronDown } from "lucide-react";
import { api, type KnowledgeRecall } from "../api";
import { useI18n } from "../i18n";

export function EvidencePanel({ vaultId, task }: { vaultId: string; task: string }) {
  const zh = useI18n().locale === "zh";
  const [open, setOpen] = useState(false);
  const [result, setResult] = useState<KnowledgeRecall>();
  const [error, setError] = useState("");
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setError("");
    setResult(undefined);
    api
      .recallMemory(vaultId, task, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) setResult(data);
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(String(e));
      });
    return () => controller.abort();
  }, [open, vaultId, task]);
  const labels = zh
    ? { current: "当前", planned: "计划", retired: "已停用", review: "待审核", conflict: "有冲突" }
    : {
        current: "Current",
        planned: "Planned",
        retired: "Retired",
        review: "Under review",
        conflict: "Conflicting",
      };
  return (
    <section className="rounded-xl border border-indigo-400/20 bg-indigo-400/5 text-xs text-zinc-300">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="flex w-full items-center gap-2 px-3.5 py-3 text-left font-medium text-indigo-200 hover:text-indigo-100"
      >
        <BookOpenCheck className="h-4 w-4" />
        {zh ? "核对依据、历史与已审核经验" : "Compare evidence, history and reviewed lessons"}
        <ChevronDown className={"ml-auto h-4 w-4 transition " + (open ? "rotate-180" : "")} />
      </button>
      {open && (
        <div
          aria-live="polite"
          className="max-h-80 space-y-3 overflow-y-auto px-3.5 pb-3.5 leading-relaxed [overflow-wrap:anywhere]"
        >
          {error ? (
            <p className="text-rose-300">{error}</p>
          ) : !result ? (
            <p>{zh ? "正在核对…" : "Checking…"}</p>
          ) : (
            <>
              {Object.values(result).every((items) => !items.length) && (
                <p>
                  {zh
                    ? "没有匹配的状态记录或经验。请试试文档中的主题名。"
                    : "No matching claims or lessons. Try a topic from a source page."}
                </p>
              )}
              {result.topics.map((t) => {
                const caution = t.status === "conflict" || t.status === "review";
                return (
                  <article key={t.topic} className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <strong className="text-zinc-100">{t.topic}</strong>
                      <span
                        className={
                          caution ? "text-amber-300" : t.current ? "text-emerald-300" : "text-sky-300"
                        }
                      >
                        {labels[t.status]} {t.current}
                      </span>
                      {t.current && t.sources > 1 && (
                        <span className="text-zinc-400">
                          {zh ? t.sources + " 个来源一致" : t.sources + " agreeing sources"}
                        </span>
                      )}
                      {t.fulfilled.length > 0 && (
                        <span className="text-emerald-300">{zh ? "与计划一致" : "Matches plan"}</span>
                      )}
                    </div>
                    {caution && (
                      <p className="text-amber-200">
                        {zh
                          ? "暂不采纳任何值。以下仅为已入库的原文记录。"
                          : "No value selected. The records below show accepted evidence only."}
                      </p>
                    )}
                    {t.evidence.map((e, i) => (
                      <div key={i} className="flex items-baseline gap-2 border-l border-white/15 pl-2">
                        <span className="shrink-0 text-zinc-400">{labels[e.phase]}</span>
                        <span>{e.value}</span>
                        <code className="ml-auto text-right text-[11px] text-indigo-200">
                          {e.slug} · L{e.line}
                        </code>
                      </div>
                    ))}
                  </article>
                );
              })}
              {result.lessons.map((l) => (
                <article key={l.slug} className="space-y-1 rounded-lg bg-black/30 p-2.5">
                  <strong className="text-emerald-300">
                    {zh ? "已审核经验" : "Reviewed lesson"} · {l.topic}
                  </strong>
                  <p>{l.solution}</p>
                  <p>
                    {zh ? "验证" : "Verification"} · {l.verification}
                  </p>
                  <p className="text-zinc-400">
                    {l.agent} · {l.slug} ← {l.evidence.join(", ")}
                  </p>
                </article>
              ))}
              {result.stale.map((l) => (
                <p key={l.slug} className="text-amber-200">
                  {l.topic} · {zh ? "依据已变化，暂停推荐" : "Evidence changed. Lesson withheld."}
                </p>
              ))}
              {result.past.length > 0 && (
                <details>
                  <summary className="cursor-pointer text-indigo-200">
                    {zh ? "历史记录" : "Previous claims"} ({result.past.length})
                  </summary>
                  {result.past.map((e, i) => (
                    <p className="mt-1 text-zinc-400" key={i}>
                      {e.proposedAt.slice(0, 10)} · {e.topic} · {labels[e.phase]} {e.value} · {e.slug} L
                      {e.line} · {e.changedBy}
                    </p>
                  ))}
                </details>
              )}
            </>
          )}
        </div>
      )}
    </section>
  );
}
