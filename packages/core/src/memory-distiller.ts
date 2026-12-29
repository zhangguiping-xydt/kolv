import type { KolvVault } from "./vault.js";
import type { ReviewProposal } from "./types.js";
import { redactSecrets } from "./secrets.js";
import { serializeCompiledMarkdown, slugify } from "./markdown.js";
import { callLLM, resolveProviderSettings, type LLMRuntimeOptions } from "./llm-client.js";
import { deriveAreaFromFiles, mineGitHotspots, type GitHotspotReport } from "./git-hotspots.js";

export { redactSecrets };
export { discoverAgentSessions, distillAgentSessions, type DiscoveredAgentSession, type SessionDistillResult } from "./session-distiller.js";
export { mineGitHotspots, type GitAreaHotspot, type GitBugPatternCluster, type GitCoChangePair, type GitHotspotReport } from "./git-hotspots.js";

type ParsedCommit = GitHotspotReport["commits"][number];

export interface GitDistillResult {
  repoDir: string;
  repoName: string;
  scannedCommits: number;
  selectedLessons: number;
  hotspotAreas?: number;
  patternClusters?: number;
  autoMerged: boolean;
  mergedSlug?: string;
  proposal: ReviewProposal | null;
  message: string;
}

/**
 * Distills recent Git bug fixes, security patches, and architectural refactors (default up to 200 commits)
 * into a structured Bug-Pattern Radar, Fragile Hotspot Map, and Engineering Gotchas page staged in
 * Kolv's Diff Review Inbox.
 */
export async function distillGitHistory(
  vault: KolvVault,
  repoDirInput: string,
  options?: {
    maxCommits?: number;
    autoMergeClean?: boolean;
    runtime?: LLMRuntimeOptions;
  }
): Promise<GitDistillResult> {
  const maxCommits = Math.max(5, Math.min(300, Math.round(options?.maxCommits ?? 200)));
  const isZh = options?.runtime?.language === "zh";
  const report = mineGitHotspots(repoDirInput, { maxCommits });
  const {
    repoDir: resolved,
    repoName,
    scannedCommits,
    commits,
    areaHotspots,
    fileHotspots,
    coChangePairs,
    patternClusters,
  } = report;

  if (commits.length === 0) {
    return {
      repoDir: resolved,
      repoName,
      scannedCommits,
      selectedLessons: 0,
      hotspotAreas: 0,
      patternClusters: 0,
      autoMerged: false,
      proposal: null,
      message: isZh
        ? `已扫描最近 ${scannedCommits} 条提交，未发现显著的修复或踩坑记录。`
        : `Scanned ${scannedCommits} recent commit(s); no substantive fix/security/perf lessons detected.`,
    };
  }

  const slug = slugify(`${repoName}-git-gotchas`);
  const existing = vault.getPage(slug);
  const now = new Date().toISOString();

  // Group top representative commits by module/area (prioritizing fix/security commits)
  const sortedLessons = [...commits].sort((a, b) => {
    const rank = (k: ParsedCommit["kind"]) => (k === "security" ? 0 : k === "fix" ? 1 : k === "perf" ? 2 : 3);
    return rank(a.kind) - rank(b.kind);
  });
  const byArea = new Map<string, ParsedCommit[]>();
  for (const c of sortedLessons.slice(0, 36)) {
    const area = deriveAreaFromFiles(c.prodFiles.length > 0 ? c.prodFiles : c.files);
    const list = byArea.get(area) ?? [];
    if (list.length < 5) {
      list.push(c);
      byArea.set(area, list);
    }
  }

  const kindLabel = (k: ParsedCommit["kind"]) =>
    isZh
      ? k === "security"
        ? "安全红线"
        : k === "fix"
          ? "Bug 踩坑"
          : k === "perf"
            ? "性能优化"
            : "架构演进"
      : k === "security"
        ? "Security Guardrail"
        : k === "fix"
          ? "Bug Fix Lesson"
          : k === "perf"
            ? "Performance"
            : "Architecture";

  let llmNarrative = "";
  const cfg = vault.getConfig();
  const resolvedProvider = resolveProviderSettings(cfg, options?.runtime);
  if (resolvedProvider.provider !== "local-heuristic") {
    try {
      const hotspotDigest = areaHotspots
        .slice(0, 10)
        .map(
          (h) =>
            `- ${h.area}: ${h.fixCount} fixes, ${h.securityCount} security, top files=[${h.topProdFiles
              .slice(0, 3)
              .map((f) => `${f.file}(${f.touches})`)
              .join(", ")}]`
        )
        .join("\n");
      const clusterDigest = patternClusters
        .slice(0, 6)
        .map(
          (cl) =>
            `- ${isZh ? cl.labelZh : cl.labelEn} (${cl.count} commits, areas: ${cl.areas.join(", ")}):\n` +
            cl.commits
              .slice(0, 4)
              .map((c) => `  * [${c.sha}] (${c.date}) ${c.subject} | files: ${c.files.slice(0, 3).join(", ")}`)
              .join("\n")
        )
        .join("\n");
      const coChangeDigest = coChangePairs
        .slice(0, 8)
        .map((p) => `- ${p.fileA} <-> ${p.fileB} (${p.count} co-fixes: ${p.sampleShas.join(", ")})`)
        .join("\n");
      const commitDigest = sortedLessons
        .slice(0, 24)
        .map(
          (c) =>
            `- [${c.sha}] (${c.date}, ${c.kind}) ${c.subject}${c.body ? ` | ${c.body.slice(0, 180)}` : ""} | files: ${(c.prodFiles.length > 0 ? c.prodFiles : c.files).slice(0, 3).join(", ")}`
        )
        .join("\n");
      const reply = await callLLM(
        cfg,
        isZh
          ? "你是资深系统工程师，正在把大样本 Git 修复历史提炼成 AI 编程助手（Codex / Claude Code / Cursor）修改和排查该项目的「可靠性故障雷达」。不要套用固定模板，完全根据这个项目自己的真实领域与历史数据，用简体中文输出两部分（不要输出 H1 标题）：\n1) **本项目高频回归模式与必守不变量**（5-8 条，每条点明根因模式、commit hash、涉及文件/模块及绝不能破坏的契约）；\n2) **跨文件联动与同类边界排查线索（Sibling-Bug Radar）**（3-5 条：结合共现耦合文件与已有修复，指出改 A 文件或查同类入口时必须同步核对哪些边界条件）。要求极度精炼、客观工程语气、杜绝空话。"
          : "You are a staff engineer distilling large-scale Git fix history into a repo-specific Reliability & Regression Radar for AI coding agents (Codex / Claude Code / Cursor). Inductively infer this project's own domain failure modes directly from the data. Output two concise sections (no H1 header):\n1) **Repo-Specific Recurring Regressions & Invariants** (5-8 concrete rules citing commit hashes and exact files/modules);\n2) **Co-Change Coupling & Sibling-Boundary Clues** (3-5 concrete clues pointing out hidden cross-file contracts and sibling entrypoints to verify). Stay maximally concrete and technical.",
        `Repository: ${repoName} (scanned ${scannedCommits} commits, ${commits.length} fix/perf/refactor matches)\n\nTop Fragile Production Hotspots:\n${hotspotDigest}\n\nCo-Change Coupled Files (fixed together >=2 times):\n${coChangeDigest || "(none)"}\n\nData-Driven Recurring Commit Topics:\n${clusterDigest || "(none)"}\n\nRepresentative Recent Fix Commits:\n${commitDigest}`,
        options?.runtime
      );
      if (reply?.trim()) llmNarrative = redactSecrets(reply.trim());
    } catch {
      // Fall back cleanly to deterministic heuristic distillation
    }
  }

  const citationCommits = sortedLessons.filter((c) => c.prodFiles.length > 0).slice(0, 8);
  const citations = (citationCommits.length > 0 ? citationCommits : sortedLessons.slice(0, 8)).map((c, idx) => ({
    id: String(idx + 1),
    source: c.prodFiles[0] ?? c.files[0] ?? `${repoName} (${c.sha})`,
    location: `${c.sha} · ${c.date}`,
    excerpt: c.subject,
  }));

  const existingPages = vault.listPages();
  const repoPrefix = slugify(repoName);
  const archLink = existingPages.find((p) => p.slug === `${repoPrefix}-architecture` || p.slug.endsWith("-architecture"));
  const relatedAreaLinks = new Set<string>();
  if (archLink) relatedAreaLinks.add(`[[${archLink.slug}|${archLink.title}]]`);
  for (const h of areaHotspots.slice(0, 8)) {
    const areaSlug = slugify(`${repoPrefix}-${h.area}`);
    const deepSlug = slugify(`${repoPrefix}-deep-${h.area}`);
    const match = existingPages.find(
      (p) => p.slug === deepSlug || p.slug === areaSlug || p.slug.endsWith(`-${slugify(h.area)}`)
    );
    if (match) relatedAreaLinks.add(`[[${match.slug}|${match.title}]]`);
  }

  // Quantitative Hotspot Table
  const hotspotTableLines: string[] = [];
  if (areaHotspots.length > 0) {
    hotspotTableLines.push(
      isZh ? "## 高频出事模块热力榜（Fix / Security Churn）" : "## Fragile Production Hotspots (Fix / Security Churn)",
      "",
      isZh
        ? "| 排名 | 模块 | Bug 修复 | 安全修复 | 高频改动生产文件 |"
        : "| Rank | Module | Bug Fixes | Security | Top Churn Production Files |",
      "|---:|---|---:|---:|---|"
    );
    areaHotspots.slice(0, 10).forEach((h, idx) => {
      const topFilesStr =
        h.topProdFiles
          .slice(0, 3)
          .map((f) => `\`${f.file}\` (${f.touches})`)
          .join(", ") || "—";
      hotspotTableLines.push(`| ${idx + 1} | \`${h.area}\` | ${h.fixCount} | ${h.securityCount} | ${topFilesStr} |`);
    });
    hotspotTableLines.push("");
  }

  // Top individual fragile files
  if (fileHotspots.length > 0) {
    const multiTouch = fileHotspots.filter((f) => f.touches >= 2).slice(0, 10);
    if (multiTouch.length > 0) {
      hotspotTableLines.push(
        isZh ? "### 反复被修的高危生产文件（≥2 次修复）" : "### Repeatedly Patched Production Files (≥2 fixes)",
        "",
        ...multiTouch.map(
          (f) =>
            `- \`${f.file}\` — **${f.touches} ${isZh ? "次修复" : "fixes"}** (\`${f.area}\`, ${f.kinds.join("/")})`
        ),
        ""
      );
    }
  }

  // Co-change coupling section (hidden cross-file contracts)
  if (coChangePairs.length > 0) {
    hotspotTableLines.push(
      isZh
        ? "### 跨文件共现耦合（同次修复同时改动 ≥2 次，隐藏契约）"
        : "### Co-Change Coupled Production Files (Fixed Together ≥2 Times)",
      "",
      ...coChangePairs.slice(0, 8).map(
        (p) =>
          `- \`${p.fileA}\` ↔ \`${p.fileB}\` — **${p.count} ${isZh ? "次联动修复" : "co-fixes"}** (${p.sampleShas
            .map((s) => `\`${s}\``)
            .join(", ")})`
      ),
      ""
    );
  }

  // Recurring Bug-Pattern Clusters section
  const clusterLines: string[] = [];
  const activeClusters = patternClusters.filter((cl) => cl.count >= 2).slice(0, 6);
  if (activeClusters.length > 0) {
    clusterLines.push(
      isZh ? "## 重复出现的根因 Bug 模式聚类" : "## Recurring Root-Cause Bug-Pattern Clusters",
      ""
    );
    for (const cl of activeClusters) {
      clusterLines.push(
        `### ${isZh ? cl.labelZh : cl.labelEn}（${cl.count} ${isZh ? "次" : "hits"} · ${cl.areas
          .slice(0, 4)
          .map((a) => `\`${a}\``)
          .join(", ")}）`
      );
      for (const c of cl.commits.slice(0, 4)) {
        const fHint = c.files.slice(0, 2).map((f) => `\`${f}\``).join(", ");
        clusterLines.push(`- \`${c.sha}\` (${c.date}) — ${c.subject}${fHint ? `（${fHint}）` : ""}`);
      }
      clusterLines.push("");
    }
  }

  const areaSections: string[] = [];
  if (relatedAreaLinks.size > 0) {
    areaSections.push(
      isZh
        ? `> 关联架构与深潜词条：${Array.from(relatedAreaLinks).join(" · ")}`
        : `> Related architecture & deep-dive entries: ${Array.from(relatedAreaLinks).join(" · ")}`,
      ""
    );
  }
  for (const [area, items] of Array.from(byArea.entries()).slice(0, 10)) {
    areaSections.push(`### \`${area}\``);
    for (const c of items.slice(0, 4)) {
      const fileHint = (c.prodFiles.length > 0 ? c.prodFiles : c.files).slice(0, 3).map((f) => `\`${f}\``).join(", ");
      const citeIdx = citationCommits.indexOf(c);
      const citeRef = citeIdx >= 0 && citeIdx < citations.length ? ` [^${citeIdx + 1}]` : "";
      areaSections.push(
        `- **[${kindLabel(c.kind)}]** \`${c.sha}\` (${c.date}) — ${c.subject}${fileHint ? `（涉及 ${fileHint}）` : ""}${citeRef}`
      );
    }
    areaSections.push("");
  }

  const archSlug = slugify(`${repoName}-architecture`);
  const hasArchPage = Boolean(vault.getPage(archSlug));

  const body = [
    isZh
      ? `# ${repoName} — Git 实战故障雷达、热点与避坑规则`
      : `# ${repoName} — Git Bug-Pattern Radar, Hotspots & Guardrails`,
    "",
    isZh
      ? `自动扫描 \`${repoName}\` 最近 **${scannedCommits} 条非合并提交**，提炼出 **${commits.length} 条**真实修复/安全/性能记录、**${areaHotspots.length} 个高频出事模块**与 **${activeClusters.length} 类重复根因模式**${hasArchPage ? `（关联 [[${archSlug}|${repoName} 架构总览]]）` : ""}。通过 MCP 接入 Codex / Claude Code / Cursor 后，Agent 可直奔脆弱边界排查同类 Bug 并避开历史雷区。[^1]`
      : `Automatically mined the last **${scannedCommits} non-merge commits** in \`${repoName}\`, extracting **${commits.length} fix/security/perf lessons**, **${areaHotspots.length} fragile production hotspots**, and **${activeClusters.length} recurring root-cause bug clusters**${hasArchPage ? ` (linked to [[${archSlug}|${repoName} Architecture]])` : ""}. Synced via MCP so Codex / Claude Code / Cursor can target fragile boundaries and avoid regressions. [^1]`,
    "",
    ...(llmNarrative
      ? [
          isZh ? "## 实战故障雷达与必守不变量" : "## Battle-Ready Bug Radar & Core Invariants",
          "",
          llmNarrative,
          "",
        ]
      : []),
    ...hotspotTableLines,
    ...clusterLines,
    isZh ? "## 按模块归类的典型历史修复" : "## Representative Module-Scoped Fix History",
    "",
    ...areaSections,
    isZh ? "## 原文溯源引用" : "## Sources & Citations",
    "",
    ...citations.map(
      (c) => `- [^${c.id}] ${c.source} | ${c.location} | "${c.excerpt.replace(/"/g, "'")}"`
    ),
  ].join("\n");

  const meta = {
    slug,
    title: isZh ? `${repoName} Git 故障雷达与避坑规则` : `${repoName} Git Bug Radar & Guardrails`,
    category: isZh ? "踩坑记录" : "Gotchas",
    tags: ["gotchas", "bug-patterns", "hotspots", "git-distilled", "agent-rules", slugify(repoName)],
    summary: isZh
      ? `从 ${repoName} 最近 ${scannedCommits} 条提交挖掘出 ${commits.length} 条修复教训、${areaHotspots.length} 个高危模块热力榜与 ${activeClusters.length} 类重复 Bug 模式。`
      : `Mined ${commits.length} fix lessons, ${areaHotspots.length} fragile hotspots, and ${activeClusters.length} recurring bug-pattern clusters from ${scannedCommits} commits of ${repoName}.`,
    updatedAt: now,
    sources: Array.from(new Set([...(existing?.sources ?? []), resolved])),
  };

  const proposal = vault.stageProposal({
    targetSlug: slug,
    title: meta.title,
    action: existing ? "update" : "create",
    reason: isZh
      ? `从 ${repoName} 最近 ${scannedCommits} 条提交中挖掘出 ${areaHotspots.length} 个高频出事模块、${activeClusters.length} 类重复根因模式与 ${commits.length} 条修复教训。`
      : `Mined ${areaHotspots.length} hotspot modules, ${activeClusters.length} recurring bug-pattern clusters, and ${commits.length} fix lessons from ${scannedCommits} commits of ${repoName}.`,
    proposedBy: isZh ? "Kolv 故障雷达" : "Kolv Bug Radar",
    newContent: serializeCompiledMarkdown(meta, body),
    citations,
    sources: [resolved],
  });

  if (options?.autoMergeClean && proposal.contradictions.length === 0) {
    const accepted = vault.acceptProposal(proposal.id);
    return {
      repoDir: resolved,
      repoName,
      scannedCommits,
      selectedLessons: commits.length,
      hotspotAreas: areaHotspots.length,
      patternClusters: activeClusters.length,
      autoMerged: true,
      mergedSlug: accepted.page.slug,
      proposal: accepted.proposal,
      message: isZh
        ? `已从 ${repoName} 最近 ${scannedCommits} 条提交挖掘 ${areaHotspots.length} 个热力模块与 ${activeClusters.length} 类重复 Bug 模式并直接入库。`
        : `Mined ${areaHotspots.length} hotspots & ${activeClusters.length} recurring bug patterns from ${scannedCommits} commits of ${repoName}.`,
    };
  }

  return {
    repoDir: resolved,
    repoName,
    scannedCommits,
    selectedLessons: commits.length,
    hotspotAreas: areaHotspots.length,
    patternClusters: activeClusters.length,
    autoMerged: false,
    proposal,
    message: isZh
      ? `已从 ${repoName} 最近 ${scannedCommits} 条提交挖掘 ${areaHotspots.length} 个热力模块与 ${activeClusters.length} 类重复 Bug 模式，等待审核入库。`
      : `Mined ${areaHotspots.length} hotspots & ${activeClusters.length} recurring bug patterns from ${scannedCommits} commits of ${repoName} for review.`,
  };
}
