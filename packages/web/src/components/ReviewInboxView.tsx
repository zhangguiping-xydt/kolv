import { useEffect, useState } from "react";
import { AlertTriangle, Check, CheckCheck, CheckCircle2, Edit3, GitCommit, GitPullRequest, Sparkles, X } from "lucide-react";
import { ApiError, type ReviewProposal } from "../api";
import { localizeSeverity, useI18n } from "../i18n";

export function ReviewInboxView({
  proposals,
  onAccept,
  onReject,
  onAcceptAll,
  onOpenPage,
}: {
  proposals: ReviewProposal[];
  onAccept: (id: string, options?: { editedContent?: string; force?: boolean }) => Promise<void>;
  onReject: (id: string) => Promise<void>;
  onAcceptAll: (onlySafe: boolean) => Promise<void>;
  onOpenPage: (slug: string) => void;
}) {
  const { t, locale } = useI18n();
  const isZh = locale === "zh";
  const [filter, setFilter] = useState<"pending" | "all">("pending");
  const pendingProposals = proposals.filter((p) => p.status === "pending");
  const batchCount = pendingProposals.filter((p) => !p.id.startsWith("learn-")).length;
  const filtered = filter === "pending" ? pendingProposals : proposals;
  const [selectedId, setSelectedId] = useState<string | null>(filtered[0]?.id ?? null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [batchBusy, setBatchBusy] = useState(false);
  const [editingProposalId, setEditingProposalId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState("");
  const [actionError, setActionError] = useState<{ proposalId: string; message: string; isStale: boolean } | null>(null);

  useEffect(() => {
    if (!selectedId || !filtered.some((p) => p.id === selectedId)) {
      setSelectedId(filtered[0]?.id ?? null);
    }
  }, [proposals, filter, selectedId, filtered]);

  const active = filtered.find((p) => p.id === selectedId) ?? filtered[0] ?? null;
  const isEditingActive = Boolean(active && editingProposalId === active.id);
  const isMutating = batchBusy || busyId !== null;

  const handleAction = async (
    id: string,
    kind: "accept" | "reject",
    options?: { force?: boolean; editedContent?: string }
  ) => {
    if (isMutating) return;
    setBusyId(id);
    setActionError(null);
    try {
      if (kind === "accept") {
        await onAccept(id, options);
        if (editingProposalId === id) setEditingProposalId(null);
      } else {
        await onReject(id);
        if (editingProposalId === id) setEditingProposalId(null);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const isStale = (err instanceof ApiError && err.status === 409 && /stale/i.test(msg)) || /stale proposal/i.test(msg);
      setActionError({ proposalId: id, message: msg, isStale });
    } finally {
      setBusyId(null);
    }
  };

  const actionLabel = (action: ReviewProposal["action"]) =>
    action === "create" ? t("actionCreate") : action === "update" ? t("actionUpdate") : t("actionDeprecate");

  const statusLabel = (status: ReviewProposal["status"]) =>
    status === "accepted" ? t("statusAccepted") : status === "rejected" ? t("statusRejected") : t("pending");

  return (
    <div className="flex h-full overflow-hidden">
      {/* Left Proposal Queue */}
      <div className="flex w-80 shrink-0 flex-col border-r border-white/8 bg-zinc-950/60">
        <div className="border-b border-white/8 px-4 py-3 space-y-2.5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs font-semibold text-zinc-200">
              <GitPullRequest className="h-4 w-4 text-indigo-400" />
              {t("reviewInbox")}
            </div>
            <div className="flex rounded-lg border border-white/8 bg-zinc-900 p-0.5 text-[11px]">
              <button
                onClick={() => setFilter("pending")}
                className={`rounded-md px-2 py-0.5 ${filter === "pending" ? "bg-white/10 text-white" : "text-zinc-400"}`}
              >
                {t("pending")} ({pendingProposals.length})
              </button>
              <button
                onClick={() => setFilter("all")}
                className={`rounded-md px-2 py-0.5 ${filter === "all" ? "bg-white/10 text-white" : "text-zinc-400"}`}
              >
                {t("all")} ({proposals.length})
              </button>
            </div>
          </div>

          {batchCount < pendingProposals.length && (
            <p className="text-xs text-amber-200">
              {isZh ? "请逐条核对测试生成的经验，确认用例覆盖了所选代码。" : "Review each test lesson separately. Check that the test covers the selected code."}
            </p>
          )}
          {batchCount > 0 && (
            <button
              disabled={isMutating}
              onClick={async () => {
                if (isMutating) return;
                setBatchBusy(true);
                setActionError(null);
                try {
                  await onAcceptAll(false);
                } catch (err) {
                  setActionError({
                    proposalId: active?.id ?? "",
                    message: err instanceof Error ? err.message : String(err),
                    isStale: false,
                  });
                } finally {
                  setBatchBusy(false);
                }
              }}
              className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-emerald-500/90 py-1.5 text-[11px] font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-40"
            >
              <CheckCheck className="h-3.5 w-3.5" />
              {t("acceptAllBtn")} ({batchCount})
            </button>
          )}
        </div>

        <div className="flex-1 overflow-y-auto p-2.5 space-y-2">
          {filtered.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 text-center text-zinc-500">
              <CheckCircle2 className="mb-2 h-8 w-8 text-emerald-500/50" />
              <p className="text-xs font-medium text-zinc-400">{t("inboxZeroTitle")}</p>
              <p className="mt-1 text-[11px]">{t("inboxZeroDesc")}</p>
            </div>
          ) : (
            filtered.map((p) => {
              const isSelected = active?.id === p.id;
              return (
                <button
                  key={p.id}
                  onClick={() => {
                    setSelectedId(p.id);
                    setActionError(null);
                  }}
                  className={`w-full rounded-xl border p-3 text-left transition ${
                    isSelected
                      ? "border-indigo-500/50 bg-indigo-500/10"
                      : "border-white/8 bg-white/[0.02] hover:border-white/15 hover:bg-white/[0.04]"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase ${
                        p.action === "create"
                          ? "bg-emerald-500/15 text-emerald-300"
                          : "bg-indigo-500/15 text-indigo-300"
                      }`}
                    >
                      {actionLabel(p.action)}
                    </span>
                    <span className="font-mono text-[11px]">
                      <span className="text-emerald-400">+{p.stats.additions}</span>{" "}
                      <span className="text-rose-400">-{p.stats.deletions}</span>
                    </span>
                  </div>
                  <div className="mt-1.5 truncate text-xs font-semibold text-zinc-100">{p.title}</div>
                  <div className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-zinc-400">{p.reason}</div>

                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    {p.contradictions.length > 0 && (
                      <span className="inline-flex items-center gap-1 rounded-md border border-rose-500/35 bg-rose-500/15 px-1.5 py-0.5 text-[10px] font-medium text-rose-300">
                        <AlertTriangle className="h-3 w-3" />
                        {p.contradictions.length} {t("contradictionBadge")}
                      </span>
                    )}
                    {p.status !== "pending" && (
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] uppercase ${
                          p.status === "accepted"
                            ? "bg-emerald-500/15 text-emerald-300"
                            : "bg-zinc-800 text-zinc-400"
                        }`}
                      >
                        {statusLabel(p.status)}
                      </span>
                    )}
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>

      {/* Right Diff Inspector */}
      <div className="flex flex-1 flex-col overflow-hidden bg-[#09090b]">
        {!active ? (
          <div className="flex h-full items-center justify-center text-xs text-zinc-500">
            {t("selectProposalHint")}
          </div>
        ) : (
          <>
            {/* Proposal Action Header */}
            <div className="flex items-start justify-between gap-4 border-b border-white/8 bg-zinc-950/80 px-6 py-3.5">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-sm font-semibold text-white">{active.title}</h2>
                  <button
                    onClick={() => onOpenPage(active.targetSlug)}
                    className="rounded bg-white/5 px-1.5 py-0.5 font-mono text-[11px] text-indigo-300 hover:bg-indigo-500/20"
                  >
                    wiki/{active.targetSlug}.md
                  </button>
                  <span className="rounded-md border border-white/10 bg-white/[0.03] px-2 py-0.5 text-[10px] text-zinc-400">
                    {active.proposedBy}
                  </span>
                </div>
                <p className="mt-1 text-xs leading-relaxed text-zinc-400">{active.reason}</p>
              </div>

              {active.status === "pending" ? (
                <div className="flex shrink-0 items-center gap-2">
                  {isEditingActive ? (
                    <>
                      <button
                        onClick={() => setEditingProposalId(null)}
                        disabled={isMutating}
                        className="rounded-lg border border-white/10 px-3 py-1.5 text-xs font-medium text-zinc-300 hover:bg-white/5 disabled:opacity-50"
                      >
                        {t("cancel")}
                      </button>
                      <button
                        onClick={() =>
                          void handleAction(active.id, "accept", { editedContent: editDraft })
                        }
                        disabled={isMutating || !editDraft.trim()}
                        className="flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-emerald-500 px-3.5 py-1.5 text-xs font-semibold text-zinc-950 shadow-lg shadow-emerald-500/20 transition hover:bg-emerald-400 disabled:opacity-50"
                      >
                        <GitCommit className="h-3.5 w-3.5" />
                        {busyId === active.id
                          ? t("committing")
                          : isZh
                            ? "保存修改并提交 Git"
                            : "Save Edit & Commit"}
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        onClick={() => {
                          setEditDraft(active.newContent);
                          setEditingProposalId(active.id);
                        }}
                        disabled={isMutating}
                        className="flex items-center gap-1.5 rounded-lg border border-white/10 px-3 py-1.5 text-xs font-medium text-zinc-300 hover:border-indigo-500/40 hover:bg-indigo-500/10 hover:text-indigo-200 disabled:opacity-50"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                        {isZh ? "编辑" : "Edit"}
                      </button>
                      <button
                        onClick={() => void handleAction(active.id, "reject")}
                        disabled={isMutating}
                        className="flex items-center gap-1.5 rounded-lg border border-white/10 px-3 py-1.5 text-xs font-medium text-zinc-300 hover:border-rose-500/40 hover:bg-rose-500/10 hover:text-rose-200 disabled:opacity-50"
                      >
                        <X className="h-3.5 w-3.5" />
                        {t("reject")}
                      </button>
                      <button
                        onClick={() => void handleAction(active.id, "accept")}
                        disabled={isMutating}
                        className="flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-emerald-500 px-3.5 py-1.5 text-xs font-semibold text-zinc-950 shadow-lg shadow-emerald-500/20 transition hover:bg-emerald-400 disabled:opacity-50"
                      >
                        <GitCommit className="h-3.5 w-3.5" />
                        {busyId === active.id ? t("committing") : t("acceptAndCommit")}
                      </button>
                    </>
                  )}
                </div>
              ) : (
                <span className="flex shrink-0 items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-3 py-1 text-xs font-medium text-zinc-300 uppercase">
                  {active.status === "accepted" ? (
                    <Check className="h-3.5 w-3.5 text-emerald-400" />
                  ) : (
                    <X className="h-3.5 w-3.5 text-rose-400" />
                  )}
                  {statusLabel(active.status)}
                </span>
              )}
            </div>

            {/* Body: Error Banner + AI Verdict + Contradiction Alerts + Unified Diff */}
            <div className="flex-1 overflow-y-auto p-6 space-y-4">
              {actionError && (!actionError.proposalId || actionError.proposalId === active.id) && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-500/40 bg-rose-500/12 px-4 py-3 text-xs text-rose-200">
                  <div className="space-y-0.5">
                    <div className="font-semibold">{actionError.message}</div>
                    {actionError.isStale && <div className="text-[11px] opacity-85">{t("staleConflictHint")}</div>}
                  </div>
                  {actionError.isStale && active.status === "pending" && (
                    <button
                      disabled={isMutating}
                      onClick={() =>
                        void handleAction(active.id, "accept", {
                          force: true,
                          ...(isEditingActive ? { editedContent: editDraft } : {}),
                        })
                      }
                      className="shrink-0 rounded-lg border border-amber-400/40 bg-amber-500/20 px-3 py-1.5 text-[11px] font-semibold text-amber-200 hover:bg-amber-500/30 disabled:opacity-50"
                    >
                      {t("forceOverwrite")}
                    </button>
                  )}
                </div>
              )}

              {active.status === "pending" && (
                <div
                  className={`flex items-start gap-3 rounded-2xl border px-4 py-3 text-xs ${
                    active.contradictions.length === 0
                      ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-200"
                      : "border-indigo-500/35 bg-indigo-500/10 text-indigo-200"
                  }`}
                >
                  <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-current" />
                  <div>
                    <div className="font-semibold">
                      {active.contradictions.length === 0 ? t("verdictSafeTitle") : t("verdictConflictTitle")}
                    </div>
                    <p className="mt-0.5 text-[11px] opacity-85">
                      {active.contradictions.length === 0 ? t("verdictSafeBody") : t("verdictConflictBody")}
                    </p>
                  </div>
                </div>
              )}

              {active.contradictions.map((c) => (
                <div
                  key={c.id}
                  className="rounded-2xl border border-rose-500/40 bg-gradient-to-br from-rose-500/12 via-rose-950/20 to-zinc-950 p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2 font-semibold text-rose-300">
                      <AlertTriangle className="h-4 w-4 shrink-0 text-rose-400" />
                      <span>{t("contradictionBanner")}</span>
                      <span className="rounded bg-rose-500/25 px-1.5 py-0.5 font-mono text-[10px] uppercase text-rose-200">
                        {localizeSeverity(c.severity, locale)}
                      </span>
                    </div>
                    <span className="whitespace-nowrap font-mono text-[11px] text-rose-300/75">{c.sourceRef}</span>
                  </div>
                  <p className="mt-1.5 text-xs text-zinc-300">{c.explanation}</p>

                  <div className="mt-3 grid gap-3 md:grid-cols-2">
                    <div className="rounded-xl border border-rose-500/25 bg-rose-950/30 p-3">
                      <div className="text-[10px] font-semibold tracking-wider text-rose-400 uppercase">
                        {t("existingClaim")}
                      </div>
                      <p className="mt-1 text-xs leading-relaxed text-zinc-200">{c.existingClaim}</p>
                    </div>
                    <div className="rounded-xl border border-emerald-500/25 bg-emerald-950/25 p-3">
                      <div className="text-[10px] font-semibold tracking-wider text-emerald-400 uppercase">
                        {t("newClaim")}
                      </div>
                      <p className="mt-1 text-xs leading-relaxed text-zinc-200">{c.newClaim}</p>
                    </div>
                  </div>
                </div>
              ))}

              {/* Git-Style Diff Panel (or Inline Markdown Editor when editing proposal before commit) */}
              {isEditingActive ? (
                <div className="overflow-hidden rounded-2xl border border-indigo-500/40 bg-zinc-950">
                  <div className="flex items-center justify-between border-b border-white/8 bg-indigo-500/10 px-4 py-2 text-[11px] text-indigo-200">
                    <span className="font-mono">wiki/{active.targetSlug}.md</span>
                    <span>
                      {isZh
                        ? "修改后的内容将在点击「保存修改并提交 Git」后写入词条"
                        : "Your edits will be written & committed when you click Save Edit & Commit"}
                    </span>
                  </div>
                  <textarea
                    value={editDraft}
                    onChange={(e) => setEditDraft(e.target.value)}
                    spellCheck={false}
                    rows={18}
                    className="w-full resize-y bg-zinc-950 p-4 font-mono text-xs leading-6 text-zinc-200 focus:outline-none"
                  />
                </div>
              ) : (
              <div className="overflow-hidden rounded-2xl border border-white/10 bg-zinc-950">
                <div className="flex items-center justify-between border-b border-white/8 bg-white/[0.02] px-4 py-2 font-mono text-[11px] text-zinc-400">
                  <span>wiki/{active.targetSlug}.md</span>
                  <span>
                    <span className="text-emerald-400">+{active.stats.additions}</span>{" "}
                    <span className="text-rose-400">-{active.stats.deletions}</span>
                  </span>
                </div>
                <div className="overflow-x-auto font-mono text-xs leading-6">
                  {active.diffLines.map((line, idx) => {
                    const rowClass =
                      line.type === "added"
                        ? "bg-emerald-500/12 text-emerald-200"
                        : line.type === "removed"
                          ? "bg-rose-500/12 text-rose-200"
                          : "text-zinc-400";
                    const prefix = line.type === "added" ? "+" : line.type === "removed" ? "-" : " ";
                    return (
                      <div key={idx} className={`flex px-3 ${rowClass}`}>
                        <span className="w-10 shrink-0 select-none text-right pr-3 text-[11px] text-zinc-600">
                          {line.oldLine ?? ""}
                        </span>
                        <span className="w-10 shrink-0 select-none text-right pr-3 text-[11px] text-zinc-600">
                          {line.newLine ?? ""}
                        </span>
                        <span className="w-5 shrink-0 select-none font-bold opacity-80">{prefix}</span>
                        <span className="whitespace-pre-wrap break-words">{line.content || " "}</span>
                      </div>
                    );
                  })}
                </div>
              </div>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
