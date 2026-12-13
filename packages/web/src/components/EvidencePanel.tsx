import { useEffect, useState } from "react";
import { BookOpenCheck, ChevronDown } from "lucide-react";
import { api, type KnowledgeRecall } from "../api";
import { useI18n } from "../i18n";

function Rating({ vaultId, id, zh }: { vaultId: string; id: string; zh: boolean }) {
  const [state, setState] = useState<"ready" | "busy" | "done" | "error">("ready");
  async function save(label: string) {
    setState("busy");
    try {
      await api.rateMemory(vaultId, id, label);
      setState("done");
    } catch {
      setState("error");
    }
  }
  if (state === "done")
    return <p className="text-emerald-300">{zh ? "反馈已保存在本地" : "Feedback saved locally"}</p>;
  return (
    <div className="flex flex-wrap items-center gap-2 border-t border-white/10 pt-2">
      <span>{zh ? "本地使用反馈" : "Local feedback"}</span>
      {Object.entries(
        zh
          ? { useful: "有帮助", wrong: "有误", stale: "已过时", miss: "没答到" }
          : { useful: "Useful", wrong: "Wrong", stale: "Outdated", miss: "Missed" },
      ).map(([value, label]) => (
        <button
          type="button"
          key={value}
          onClick={() => void save(value)}
          disabled={state === "busy"}
          className="rounded-md bg-white/5 px-2 py-1 hover:bg-white/10"
        >
          {label}
        </button>
      ))}
      {state === "error" && (
        <span className="text-amber-200">
          {zh
            ? "无法保存，请检查是否已评价或记录期已结束。"
            : "Could not save. Check for a prior rating or an ended study."}
        </span>
      )}
    </div>
  );
}

interface EvidenceProps {
  vaultId: string;
  task: string;
  when?: Record<string, string>;
  setWhen: (conditions?: Record<string, string>) => void;
}

export function EvidencePanel(props: EvidenceProps) {
  const zh = useI18n().locale === "zh";
  const [open, setOpen] = useState(false);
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
      {open && <EvidenceResults {...props} />}
    </section>
  );
}

function EvidenceResults({ vaultId, task, when, setWhen }: EvidenceProps) {
  const zh = useI18n().locale === "zh";
  const [details, setDetails] = useState(false);
  const [result, setResult] = useState<KnowledgeRecall>();
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    setError("");
    setResult(undefined);
    api
      .recallMemory(vaultId, task, controller.signal, details, when)
      .then((data) => {
        if (!controller.signal.aborted) setResult(data);
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(String(e));
      });
    return () => controller.abort();
  }, [vaultId, task, details, when]);
  const labels = zh
    ? {
        current: "当前",
        planned: "计划",
        retired: "已停用",
        review: "待审核",
        conflict: "有冲突",
        default: "文档默认值",
      }
    : {
        current: "Current",
        default: "Documented default",
        planned: "Planned",
        retired: "Retired",
        review: "Under review",
        conflict: "Conflicting",
      };
  return (
    <div
      aria-live="polite"
      className="max-h-80 space-y-3 overflow-y-auto px-3.5 pb-3.5 leading-relaxed [overflow-wrap:anywhere]"
    >
      <div className="flex flex-wrap gap-3">
        <button
          type="button"
          className="text-indigo-200 underline underline-offset-4"
          aria-pressed={details}
          onClick={() => setDetails(!details)}
        >
          {details
            ? zh
              ? "只看结论与出处"
              : "Show conclusions and sources"
            : zh
              ? "查看验证记录与历史"
              : "Load verification and history"}
        </button>
        {when && (
          <button type="button" className="text-zinc-300" onClick={() => setWhen(undefined)}>
            {zh ? "清除条件" : "Clear conditions"}
          </button>
        )}
      </div>
      {error ? (
        <p className="text-rose-300">{error}</p>
      ) : !result ? (
        <p>{zh ? "正在核对…" : "Checking…"}</p>
      ) : (
        <>
          {result.conditionMismatch ? (
            <div className="space-y-2">
              <p className="text-amber-200">
                {result.sourceHint && !result.requiredKeys?.length
                  ? zh
                    ? "仅匹配源码，请核对经验主题。"
                    : "Source match only. Check the lesson topic."
                  : zh
                    ? "适用条件不足或不符。仅填写已确认的条件，无法确认时请查看源码。"
                    : "Conditions missing or different. Use confirmed values only or check the source."}
              </p>
              {result.sourceHint && (
                <p>
                  {zh ? "仅供定位" : "Navigation only"} ·{" "}
                  <code>
                    {result.sourceHint.file}:{result.sourceHint.line} {result.sourceHint.symbol}
                  </code>
                </p>
              )}
              {!!result.requiredKeys?.length && (
                <form
                  className="flex flex-wrap items-end gap-2"
                  onSubmit={(event) => {
                    event.preventDefault();
                    const entries = new FormData(event.currentTarget);
                    const facts = Object.fromEntries(
                      [...entries.entries()].map(([k, v]) => [k, String(v)]).filter(([, v]) => v),
                    );
                    setWhen(Object.keys(facts).length ? facts : undefined);
                  }}
                >
                  {result.requiredKeys.map((key) => (
                    <label key={key} className="flex flex-col gap-1">
                      {key}
                      <input
                        name={key}
                        defaultValue={when?.[key]}
                        maxLength={240}
                        autoComplete="off"
                        className="rounded-md border border-white/15 bg-black/20 px-2 py-1.5 text-zinc-100"
                      />
                    </label>
                  ))}
                  <button type="submit" className="rounded-md bg-indigo-500/30 px-3 py-1.5">
                    {zh ? "核对条件" : "Check conditions"}
                  </button>
                </form>
              )}
            </div>
          ) : result.ambiguousAlias ? (
            <p className="text-amber-200">
              {zh
                ? "经验或函数有歧义，请核对完整主题或路径。"
                : "Ambiguous lesson or function. Check the full topic or path."}
            </p>
          ) : (
            [result.topics, result.lessons, result.stale, result.past ?? []].every(
              (items) => !items.length,
            ) && (
              <p>
                {zh
                  ? "没有匹配的状态记录或经验。请试试文档中的主题名。"
                  : "No matching claims or lessons. Try a topic from a source page."}
              </p>
            )
          )}
          {result.topics.map((t) => {
            const caution = t.status === "conflict" || t.status === "review";
            return (
              <article key={t.topic} className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <strong className="text-zinc-100">{t.topic}</strong>
                  <span
                    className={caution ? "text-amber-300" : t.current ? "text-emerald-300" : "text-sky-300"}
                  >
                    {labels[t.status]} {t.current ?? t.defaultValue}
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
          {result.lessons.map((l, i) => (
            <article key={l.slug ?? i} className="space-y-1 rounded-lg bg-black/30 p-2.5">
              <strong className="text-emerald-300">
                {zh ? "已审核经验" : "Reviewed lesson"}
                {l.topic && " · " + l.topic}
              </strong>
              <p>{l.solution}</p>
              {l.verification && (
                <p>
                  {zh ? "验证" : "Verification"} · {l.verification}
                </p>
              )}
              {l.when && (
                <p>
                  {zh ? "适用条件" : "Conditions"} ·{" "}
                  {Object.entries(l.when)
                    .map(([k, v]) => k + "=" + v)
                    .join(", ")}
                </p>
              )}
              {l.agent && (
                <p className="text-zinc-400">
                  {l.agent} · {l.slug}
                </p>
              )}
              {!!l.evidence?.length && (
                <p>
                  {zh ? "出处" : "Evidence"} · {l.evidence.join(", ")}
                </p>
              )}
              {l.code?.map((f) => (
                <p key={f}>
                  {zh ? "已核对源码" : "Checked source"} · <code>{f}</code>
                </p>
              ))}
              {l.aliases?.length ? (
                <p>
                  {zh ? "业务别名" : "Aliases"} · {l.aliases.join(", ")}
                </p>
              ) : null}
              {l.learnedAliases?.map((term) => (
                <p key={term.alias} className="text-indigo-200">
                  {zh ? "术语出处" : "Term source"} · {term.alias} = {term.name} · {term.slug} L{term.line}
                </p>
              ))}
            </article>
          ))}
          {result.stale.map((l) => (
            <p key={l.slug} className="text-amber-200">
              {l.topic} · {zh ? "依据已变化，暂停推荐" : "Evidence changed. Lesson withheld."}
            </p>
          ))}
          {result.observationId && (
            <Rating key={result.observationId} vaultId={vaultId} id={result.observationId} zh={zh} />
          )}
          {result.past && result.past.length > 0 && (
            <details>
              <summary className="cursor-pointer text-indigo-200">
                {zh ? "历史记录" : "Previous claims"} ({result.past.length})
              </summary>
              {result.past.map((e, i) => (
                <p className="mt-1 text-zinc-400" key={i}>
                  {e.proposedAt.slice(0, 10)} · {e.topic} · {labels[e.phase]} {e.value} · {e.slug} L{e.line} ·{" "}
                  {e.changedBy}
                </p>
              ))}
            </details>
          )}
        </>
      )}
    </div>
  );
}
