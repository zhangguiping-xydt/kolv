import { createHash } from "node:crypto";
import { parseFrontmatter, serializeMarkdown, slugify } from "./markdown.js";
import { redactSecrets } from "./memory-distiller.js";
import { LOCATION_TAG } from "./source-locations.js";
import type { Contradiction, ReviewProposal, WikiPage } from "./types.js";
import type { KolvVault } from "./vault.js";

const LESSON = "kolv-lesson";
export const FACTS = "kolv-evidence";
type Phase = "current" | "planned" | "retired";
type Statement = { topic: string; phase: Phase; value: string; line: number };
type Evidence = Statement & { slug: string };
type Source = Pick<WikiPage, "body" | "slug" | "tags">;
const normalize = (s: string) => s.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();
const hash = (s: string) => createHash("sha256").update(s).digest("hex");
const safe = (s: string) =>
  redactSecrets(s)
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .trim();
const standalone =
  /^(current|planned|retired|当前|现用|计划|已停用|已废弃)\s+(.{1,80}?)\s*[:：=]\s*(.{1,180})$/i;
const sentence =
  /^(.{1,80}?)\s*(当前使用|目前使用|现为|目前是|现在是|已(?:经)?(?:改为|迁移至|切换到)|计划迁移至|计划使用|不再使用|已停用|\s+(?:(?:currently|now) uses|has (?:migrated|moved|switched) to|is now set to|plans to use|no longer uses)\s+)(.{1,180})$/i;
const phases = (s: string): Phase =>
  /计划|plan/i.test(s) ? "planned" : /停用|废弃|不再|retired|no longer/i.test(s) ? "retired" : "current";

// Keep environment qualifiers on the subject. A past migration alone
// is not evidence that the original value was retired everywhere.
function parseAssertion(text: string) {
  const label = standalone.exec(text);
  if (label) return { topic: label[2], phase: phases(label[1]), value: label[3] };
  const use = sentence.exec(text);
  if (use) return { topic: use[1], phase: phases(use[2]), value: use[3] };
  const moved =
    /^(.{1,80}?)已(?:经)?从.{1,80}?(?:切换?到|迁移至|迁移到|改为)了?\s*(.{1,180})$/u.exec(text) ??
    /^we (?:have )?(?:moved|switched|migrated) (?:the )?(.{1,80}?) (?:from .{1,80}? )?to (.{1,180}?)(?: last (?:week|weekend|month)| yesterday)?$/i.exec(
      text,
    ) ??
    /^(?:our|the) new (.{1,80}?) is (.{1,180})$/i.exec(text);
  if (moved) return { topic: moved[1], phase: "current" as const, value: moved[2] };
}

// Only short, explicit assertions qualify. Quotes, examples, questions and
// ordinary paragraphs must not silently become accepted operational facts.
export function extractStatements(text: string): Statement[] {
  const result: Statement[] = [];
  let fence = "";
  for (const [index, raw] of text.slice(0, 100_000).split(/\r?\n/).entries()) {
    const row = raw.trim();
    const marker = /^(\x60{3,}|~{3,})/.exec(row)?.[1];
    if (marker) {
      if (!fence) fence = marker;
      else if (row.startsWith(fence) && /^(\x60+|~+)$/.test(row)) fence = "";
      continue;
    }
    if (fence || row.length > 340 || /^(?:>|#)/.test(row) || /^(?: {4}|\t)/.test(raw)) continue;
    const plain = row
      .replace(/^[-*]\s+/, "")
      .replace(/\s*\[\^\d+\]$/, "")
      .replace(/[。.！!]$/, "")
      .trim();
    const claim = parseAssertion(plain);
    if (!claim) continue;
    const { phase } = claim;
    const topic = claim.topic.trim();
    const value = claim.value.trim();
    if (
      !/^[\p{L}\p{N}][\p{L}\p{N} ._/#()+-]{0,79}$/u.test(topic) ||
      !value ||
      /[,，]|\b(?:but|unless|except|and then|not|instead|will|tomorrow|next week|plans to)\b|但是|尚未|取决于|并非|预计|计划迁移/i.test(
        value,
      ) ||
      (phase === "current" &&
        /^(?:假如|如果|若|建议|拟|计划|希望|预期|suppose\b|planned\b|proposed\b)/i.test(topic)) ||
      /[?？。；;|<>]|\[\[|https?:\/\/|(?:^|\s)(?:might|maybe|if|example|probably)\b|是否|可能|假设|例如|示例/i.test(
        plain,
      ) ||
      /(?:secret|password|token|credential|api[-_ ]?key|密码|密钥)/i.test(topic) ||
      safe(plain) !== plain
    )
      continue;
    result.push({ topic, value, phase, line: index + 1 });
    if (result.length >= 64) break;
  }
  return result;
}

export function statementSection(text: string, isZh: boolean) {
  const facts = extractStatements(text);
  if (!facts.length) return "";
  return [
    isZh ? "## 状态与来源行" : "## Status and source lines",
    "",
    ...facts.map(
      (f) =>
        "- [L" +
        f.line +
        "] " +
        (isZh ? { current: "当前", planned: "计划", retired: "已停用" }[f.phase] : f.phase) +
        " " +
        f.topic +
        ": " +
        f.value,
    ),
  ].join("\n");
}

function pageEvidence(p: Source): Evidence[] {
  if (p.tags.includes(LOCATION_TAG) || p.tags.includes(LESSON)) return [];
  if (!p.tags.includes(FACTS)) {
    // Summaries may remove Markdown indentation from code examples. Never
    // infer extra facts from a heuristic summary without a reviewed section.
    if (
      /^## (?:Key Takeaways|核心要点)$/m.test(p.body) &&
      /^## (?:Sources & Citations|原文溯源引用)$/m.test(p.body)
    )
      return [];
    return extractStatements(p.body).map((s) => ({ ...s, slug: p.slug }));
  }
  // Machine-generated summaries repeat some lines. Count only the source
  // line references in the reviewed status section of a compiled page.
  const section =
    p.body.split(/^## (?:状态与来源行|Status and source lines)\s*$/m)[1]?.split(/^## /m)[0] ?? "";
  return section.split("\n").flatMap((row) => {
    const m = /^- \[L([1-9]\d{0,6})\] (.+)$/.exec(row);
    const f = m && extractStatements(m[2])[0];
    return f ? [{ ...f, slug: p.slug, line: Number(m![1]) }] : [];
  });
}

export function statusConflicts(slug: string, raw: string, pages: WikiPage[]): Contradiction[] {
  const { meta, body } = parseFrontmatter(raw);
  const incoming = pageEvidence({ slug, body, tags: meta.tags ?? [] });
  const previous = pages.find((p) => p.slug === slug);
  if (!incoming.length && (!previous || !pageEvidence(previous).length)) return [];
  const byTopic = new Map<string, Evidence[]>();
  for (const e of incoming) {
    const key = normalize(e.topic);
    if (!byTopic.has(key)) byTopic.set(key, []);
    byTopic.get(key)!.push(e);
  }
  // One gate per affected topic. Keep the actual earlier source in the
  // warning, including when a retired value is proposed as current again.
  const conflicts = new Map<string, Contradiction>();
  const describe = (e: Evidence) => e.phase + " " + e.topic + " = " + e.value;
  for (const earlier of [...pages.flatMap(pageEvidence), ...incoming]) {
    const key = normalize(earlier.topic);
    if (conflicts.has(key) || earlier.phase === "planned") continue;
    const matches = byTopic.get(key) ?? [];
    const clash = matches.find((next) => {
      const sameValue = normalize(earlier.value) === normalize(next.value);
      if (earlier.phase === "retired") return next.phase === "current" && sameValue;
      return next.phase === "current" ? !sameValue : next.phase === "retired" && sameValue;
    });
    const removed =
      earlier.slug === slug && earlier.phase === "current" && !matches.some((b) => b.phase === "current");
    if (!clash && !removed) continue;
    conflicts.set(key, {
      id: "state-" + hash(key).slice(0, 12),
      topic: earlier.topic,
      severity: "high",
      sourceRef: earlier.slug,
      existingClaim: describe(earlier),
      newClaim: clash ? describe(clash) : "Current assertion removed",
      explanation: "Verify the effective value against [[" + earlier.slug + "]] before publishing.",
    });
  }
  return [...conflicts.values()];
}

export interface LessonInput {
  topic: string;
  solution: string;
  verification: string;
  evidence: string[];
  agentName?: string;
  slug?: string;
  reason?: string;
}
function revision(page: WikiPage) {
  return hash(
    JSON.stringify([page.title, page.sources, page.sourceRevision, page.body.replace(/\r\n/g, "\n").trim()]),
  );
}
type Lesson = {
  slug: string;
  topic: string;
  solution: string;
  verification: string;
  agent: string;
  bindings: { slug: string; digest: string }[];
};
function readLesson(p: Source): Lesson | undefined {
  if (!p.tags.includes(LESSON)) return;
  const body = p.body.replace(/\r\n/g, "\n");
  const [, topic, solution, verification, agent] =
    /^# (.+)\n\n- Solution: (.+)\n- Verification: (.+)\n- Agent: (.+)$/m.exec(body) ?? [];
  const bindings = [...body.matchAll(/^- \[\[([^\]\n]+)\]\] @ ([a-f0-9]{64})$/gm)].map((m) => ({
    slug: m[1],
    digest: m[2],
  }));
  if (!topic || !solution || !verification || !agent || !bindings.length || bindings.length > 8) return;
  return {
    slug: p.slug,
    topic: safe(topic),
    solution: safe(solution),
    verification: safe(verification),
    agent: safe(agent),
    bindings,
  };
}

export function proposeLesson(vault: KolvVault, input: LessonInput) {
  vault.refreshIfStale();
  const field = (s: string, n: number) => {
    if (typeof s !== "string" || !s.trim() || s.length > n || /[\r\n]|\[\[|\]\]|[<>]/.test(s))
      throw new Error("Expected a short, single-line lesson field");
    const clean = safe(s);
    if (!clean) throw new Error("Empty lesson field");
    return clean;
  };
  const topic = field(input.topic, 120),
    solution = field(input.solution, 400),
    verification = field(input.verification, 240);
  const agent = field(input.agentName ?? "Local user", 80);
  const slug = slugify(input.slug ?? "lesson-" + topic);
  if (!Array.isArray(input.evidence) || !input.evidence.length || input.evidence.length > 8)
    throw new Error("Provide 1 to 8 accepted evidence slugs");
  const snapshot = vault.knowledge();
  const existing = vault.getPage(slug);
  if (existing && !existing.tags.includes(LESSON)) throw new Error("This slug belongs to an ordinary page");
  const bindings = [...new Set(input.evidence)].map((key) => {
    if (typeof key !== "string" || key !== slugify(key) || key === slug)
      throw new Error("Invalid evidence slug");
    const page = vault.getPage(key);
    if (!page || page.tags.includes(LESSON) || snapshot.blocked.has(key))
      throw new Error("Expected a current, accepted evidence page");
    return "- [[" + key + "]] @ " + revision(page);
  });
  const body = [
    "# " + topic,
    "",
    "- Solution: " + solution,
    "- Verification: " + verification,
    "- Agent: " + agent,
    "",
    "## Evidence",
    "",
    ...bindings,
  ].join("\n");
  return vault.stageProposal({
    targetSlug: slug,
    title: topic,
    reason: input.reason
      ? safe(input.reason).slice(0, 1000)
      : "Review the solution, verification and linked evidence.",
    proposedBy: agent,
    newContent: serializeMarkdown(
      {
        slug,
        title: topic,
        category: "Lessons",
        tags: [LESSON, "agent"],
        summary: solution,
        updatedAt: new Date().toISOString(),
        sources: ["lesson://" + slug],
      },
      body,
    ),
    sources: [agent],
  });
}

export function checkLesson(raw: string, slug: string, pages: WikiPage[], blocked: Set<string>) {
  const { body, meta } = parseFrontmatter(raw);
  const lesson = readLesson({ slug, body, tags: meta.tags ?? [] });
  if (!lesson || !isFresh(lesson, pages, blocked))
    throw new Error("Stale or malformed lesson. Reconfirm its evidence and propose it again.");
}
function isFresh(lesson: Lesson, pages: WikiPage[], blocked: Set<string>) {
  return lesson.bindings.every(({ slug, digest }) => {
    const p = pages.find((p) => p.slug === slug);
    return !!p && !p.tags.includes(LESSON) && !blocked.has(slug) && revision(p) === digest;
  });
}

type Topic = {
  topic: string;
  status: "current" | "planned" | "retired" | "conflict" | "review";
  current?: string;
  planned: string[];
  fulfilled: string[];
  retired: string[];
  evidence: Evidence[];
  sources: number;
};
function unique(items: Evidence[]) {
  return [...new Map(items.map((e) => [normalize(e.value), e.value])).values()];
}

export function knowledgeState(pages: WikiPage[], pending: ReviewProposal[], missing: Set<string>) {
  const groups = new Map<string, Evidence[]>();
  const blocked = new Set(missing);
  const reviewing = new Set<string>();
  const bySlug = new Map(pages.map((p) => [p.slug, p]));
  for (const p of pending) {
    if (p.oldContent !== (bySlug.get(p.targetSlug)?.rawMarkdown ?? "")) continue;
    for (const c of p.contradictions)
      if (c.topic && c.id.startsWith("state-")) reviewing.add(normalize(c.topic));
    if (p.compilerRevision && p.oldContent && p.newContent !== p.oldContent) blocked.add(p.targetSlug);
  }
  for (const page of pages) {
    if (missing.has(page.slug)) continue;
    for (const e of pageEvidence(page)) {
      const key = normalize(e.topic);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key)!.push(e);
    }
  }
  const topics: Topic[] = [];
  for (const [key, entries] of groups) {
    const current = entries.filter((e) => e.phase === "current");
    const values = unique(current);
    const retired = unique(entries.filter((e) => e.phase === "retired"));
    const targets = unique(entries.filter((e) => e.phase === "planned"));
    const planned = targets.filter(
      (v) => ![...values, ...retired].some((s) => normalize(s) === normalize(v)),
    );
    const conflict =
      values.length > 1 || retired.some((v) => values.some((s) => normalize(v) === normalize(s)));
    const status = reviewing.has(key)
      ? "review"
      : conflict
        ? "conflict"
        : values.length
          ? "current"
          : planned.length
            ? "planned"
            : "retired";
    if (conflict || status === "review") for (const e of entries) blocked.add(e.slug);
    const seen = new Set<string>();
    const evidence = entries.filter((e) => {
      const id = JSON.stringify([e.slug, e.phase, normalize(e.value)]);
      if (seen.has(id)) return false;
      seen.add(id);
      return true;
    });
    const sources = new Set(current.map((e) => bySlug.get(e.slug)?.sources[0] || e.slug)).size;
    const fulfilled =
      status === "current" ? targets.filter((v) => normalize(v) === normalize(values[0])) : [];
    topics.push({
      topic: entries[0].topic,
      status,
      current: status === "current" ? values[0] : undefined,
      planned,
      fulfilled,
      retired,
      evidence,
      sources,
    });
  }
  const lessons: Lesson[] = [];
  const stale: { slug: string; topic: string }[] = [];
  for (const p of pages.filter((p) => p.tags.includes(LESSON))) {
    const lesson = readLesson(p);
    if (lesson && isFresh(lesson, pages, blocked)) lessons.push(lesson);
    else {
      blocked.add(p.slug);
      stale.push({ slug: p.slug, topic: p.title });
    }
  }
  return { topics, lessons, stale, blocked };
}
export type KnowledgeState = ReturnType<typeof knowledgeState>;

function relevant(query: string, topic: string) {
  const q = normalize(query),
    t = normalize(topic);
  if (!q || !t) return false;
  const contains = (text: string, part: string) =>
    text.includes(part) &&
    (!/[a-z0-9_]/i.test(part) ||
      (" " + text.replace(/[^a-z0-9_]+/gi, " ") + " ").includes(
        " " + part.replace(/[^a-z0-9_]+/gi, " ") + " ",
      ));
  if (t.length >= 2 && contains(q, t)) return true;
  if (q.length >= 3 && contains(t, q)) return true;
  const words = (s: string): string[] => s.match(/[a-z0-9_]{3,}|[\p{Script=Han}]{2,}/gu) ?? [];
  const keys = words(t);
  return keys.length >= 2 && keys.every((k) => words(q).includes(k));
}
export function recall(state: KnowledgeState, task: string) {
  const topics = state.topics.filter((t) => relevant(task, t.topic)).slice(0, 8);
  const related = new Set(topics.flatMap((t) => t.evidence.map((e) => e.slug)));
  const lessons = state.lessons
    .filter((l) => relevant(task, l.topic) || l.bindings.some((b) => related.has(b.slug)))
    .slice(0, 4)
    .map(({ bindings, ...lesson }) => ({ ...lesson, evidence: bindings.map((b) => b.slug) }));
  const stale = state.stale.filter((l) => relevant(task, l.topic)).slice(0, 8);
  return { topics, lessons, stale };
}

export function recallKnowledge(vault: KolvVault, task: string) {
  vault.refreshIfStale();
  const report = recall(vault.knowledge(), task);
  const past = vault
    .listProposals("accepted")
    .flatMap((p) => {
      if (!p.oldContent || p.oldContent === p.newContent) return [];
      const { body, meta } = parseFrontmatter(p.oldContent);
      const prior = pageEvidence({ slug: p.targetSlug, body, tags: meta.tags ?? [] });
      const next = parseFrontmatter(p.newContent);
      const after = pageEvidence({ slug: p.targetSlug, body: next.body, tags: next.meta.tags ?? [] });
      return prior
        .filter(
          (e) =>
            relevant(task, e.topic) &&
            !after.some(
              (n) =>
                n.phase === e.phase &&
                normalize(n.topic) === normalize(e.topic) &&
                normalize(n.value) === normalize(e.value),
            ),
        )
        .map((e) => ({ ...e, changedBy: p.id, proposedAt: p.createdAt }));
    })
    .slice(0, 24);
  return { ...report, past };
}

export function knowledgeLines(report: ReturnType<typeof recall>, zh: boolean) {
  const lines: string[] = [];
  for (const t of report.topics) {
    const cite = (e: Evidence) => "[[" + e.slug + "]] L" + e.line;
    const refs = [...new Set(t.evidence.filter((e) => e.phase === "current" || !t.current).map(cite))]
      .slice(0, 3)
      .join(" ");
    if (t.status === "conflict" || t.status === "review") {
      lines.push(
        "⚠ " +
          t.topic +
          (zh ? " 存在分歧或待审核，暂不采用。" : " is disputed or under review. Verify before use. ") +
          refs,
      );
      continue;
    }
    if (t.current) {
      const count =
        t.sources > 1
          ? zh
            ? " · " + t.sources + " 个来源一致"
            : " · " + t.sources + " agreeing sources"
          : "";
      const plan = t.fulfilled.length
        ? t.evidence.find((e) => e.phase === "planned" && normalize(e.value) === normalize(t.current!))
        : undefined;
      lines.push(
        (zh ? "当前 " : "Current ") +
          t.topic +
          " = " +
          t.current +
          " " +
          refs +
          count +
          (plan ? (zh ? " · 与计划一致 " : " · Matches plan ") + cite(plan) : ""),
      );
    }
    for (const [phase, values] of [
      ["planned", t.planned],
      ["retired", t.retired],
    ] as const) {
      for (const value of values.slice(0, 2)) {
        const e = t.evidence.find((e) => e.phase === phase && normalize(e.value) === normalize(value))!;
        lines.push(
          (zh
            ? phase === "planned"
              ? "计划中，未确认生效 "
              : "已停用 "
            : phase === "planned"
              ? "Planned only "
              : "Retired ") +
            t.topic +
            " = " +
            value +
            " " +
            cite(e),
        );
      }
    }
  }
  for (const lesson of report.stale)
    lines.push(
      "⚠ [[" +
        lesson.slug +
        "]]" +
        (zh ? " 依据变化，请重新核实。" : " Evidence changed. Recheck before reuse."),
    );
  for (const lesson of report.lessons)
    lines.push(
      (zh ? "已审核经验 " : "Reviewed lesson ") +
        lesson.topic +
        " — " +
        lesson.solution +
        (zh ? " · 验证 " : " · Verified by ") +
        lesson.verification +
        " [[" +
        lesson.slug +
        "]] ← " +
        lesson.evidence.map((s) => "[[" + s + "]]").join(" "),
    );
  return lines;
}
