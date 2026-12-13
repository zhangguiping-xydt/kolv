import { useEffect, useState } from "react";
import { ChevronDown, GitFork } from "lucide-react";
import { api, type ChangeImpact } from "../api";
import { useI18n } from "../i18n";

type Props = { vaultId: string; task: string; when?: Record<string, string> };

export function ImpactPanel(props: Props) {
  const zh = useI18n().locale === "zh";
  const [open, setOpen] = useState(false);
  return (
    <section className="rounded-xl border border-teal-400/20 bg-teal-400/5 text-xs text-zinc-300">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="flex w-full items-center gap-2 px-3.5 py-3 text-left font-medium text-teal-200 hover:text-teal-100"
      >
        <GitFork className="h-4 w-4" />
        {zh ? "检查修改范围" : "Check change impact"}
        <ChevronDown className={"ml-auto h-4 w-4 transition " + (open ? "rotate-180" : "")} />
      </button>
      {open && <ImpactResults {...props} />}
    </section>
  );
}

function ImpactResults({ vaultId, task, when }: Props) {
  const zh = useI18n().locale === "zh";
  const [data, setData] = useState<ChangeImpact>();
  const [failed, setFailed] = useState(false);
  const [selected, setSelected] = useState("");
  const [excerpt, setExcerpt] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    api
      .impact(vaultId, task, controller.signal, when)
      .then((value) => {
        if (!controller.signal.aborted) setData(value);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, [vaultId, task, when]);
  useEffect(() => {
    if (!selected) return;
    let active = true;
    api
      .previewCitation(vaultId, { source: "", location: selected, indexed: true })
      .then((value) => {
        if (active)
          setExcerpt(
            value.lines?.map((l) => l.line + "  " + l.text).join("\n") ||
              (zh ? "无法核对声明，请重新编译。" : "Recompile to verify this declaration."),
          );
      })
      .catch(() => {
        if (active) setExcerpt(zh ? "无法核对声明，请重新编译。" : "Recompile to verify this declaration.");
      });
    return () => {
      active = false;
    };
  }, [selected, vaultId, zh]);
  const labels = zh
    ? {
        entry: "入口",
        caller: "调用方",
        callee: "被调用方",
        "typed-use": "类型推断",
        named: "需求点名",
        "task-match": "需求相关",
        parallel: "同类接口",
      }
    : {
        entry: "Entry",
        caller: "Caller",
        callee: "Callee",
        "typed-use": "Inferred type",
        named: "Named in task",
        "task-match": "Task match",
        parallel: "Similar API",
      };
  const messages = zh
    ? {
        stale: "源码或依据已变化，请重新编译并复核。",
        ambiguous: "有多个候选，请指定完整路径和声明行。",
        unavailable: "请先编译项目并审核源码索引。",
        "low-confidence": "线索不足，请尝试函数名或文件路径和行号。",
      }
    : {
        stale: "Sources or evidence changed. Recompile and review.",
        ambiguous: "Multiple candidates. Specify a path and declaration line.",
        unavailable: "Compile the project and review its index first.",
        "low-confidence": "Try a function name or path and line.",
      };
  const rows = data?.entry
    ? [{ ...data.entry, reason: "entry" as const, at: undefined }, ...data.checks]
    : [];
  return (
    <div aria-live="polite" className="space-y-2 px-3.5 pb-3.5 leading-relaxed">
      {failed ? (
        zh ? (
          "无法检查修改范围。"
        ) : (
          "Could not check change impact."
        )
      ) : !data ? (
        zh ? (
          "正在核对源码…"
        ) : (
          "Checking sources…"
        )
      ) : data.withheld ? (
        messages[data.withheld]
      ) : (
        <>
          <p className="text-zinc-400">
            {zh
              ? "点击位置查看源码。关联项仅供核对，修改前请确认实际影响。"
              : "Select a location to preview source. Verify the impact before editing."}
          </p>
          {rows.map((row) => {
            const active = selected === row.location;
            return (
              <div key={row.location}>
                <button
                  type="button"
                  aria-expanded={active}
                  onClick={() => {
                    setExcerpt("");
                    setSelected(active ? "" : row.location);
                  }}
                  className="flex w-full flex-wrap items-center gap-x-2 gap-y-1 rounded-md bg-black/20 px-2.5 py-2 text-left hover:bg-white/10"
                >
                  <span className="text-teal-200">{labels[row.reason]}</span>
                  <code className="[overflow-wrap:anywhere]">{row.symbol}</code>
                  <code className="ml-auto text-zinc-400 [overflow-wrap:anywhere]">{row.location}</code>
                </button>
                {row.at && (
                  <div className="px-2.5 pt-1 text-zinc-400 [overflow-wrap:anywhere]">
                    {zh ? "引用位置" : "Reference"} ·{" "}
                    {(row.reason === "caller" ? row.location : data.entry!.location).split(":")[0]}:{row.at}
                  </div>
                )}
                {active && (
                  <pre className="mt-1 max-h-40 overflow-auto rounded-md bg-black/30 p-2.5 text-[11px]">
                    {excerpt || "…"}
                  </pre>
                )}
              </div>
            );
          })}
          {rows.length === 1 && (
            <p>{zh ? "暂未找到可靠的关联位置。" : "No other supported locations found."}</p>
          )}
        </>
      )}
    </div>
  );
}
