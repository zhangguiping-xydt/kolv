import { createHash } from "node:crypto";
import { parseFrontmatter, serializeMarkdown, slugify } from "./markdown.js";
import { redactSecrets } from "./memory-distiller.js";
import { explicitProse, type Phase } from "./prose.js";
import {
  lessonConditions,
  parseConditions,
  lessonQuery,
  sameConditions,
  type LessonConditions,
} from "./lesson-conditions.js";
import { recordLookup } from "./usage-study.js";
import type { CodeRevision, Regression } from "./lesson-code.js";
import { LOCATION_TAG } from "./source-locations.js";
import { businessTerms, matchedTerms, termKey as normalize, type BusinessTerm } from "./business-terms.js";
import type { Contradiction, ReviewProposal, WikiPage } from "./types.js";
import type { KolvVault } from "./vault.js";

const LESSON = "kolv-lesson";
export const FACTS = "kolv-evidence";

type Statement = { topic: string; phase: Phase; value: string; line: number };
type Evidence = Statement & { slug: string };
type Source = Pick<WikiPage, "body" | "slug" | "tags">;
const hash = (s: string) => createHash("sha256").update(s).digest("hex");
const safe = (s: string) =>
  redactSecrets(s)
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .trim();
const standalone =
  /^(current|planned|retired|default|默认值|当前|现用|计划|已停用|已废弃)\s+(.{1,80}?)\s*[:：=]\s*(.{1,180})$/i;
const sentence =
  /^(.{1,80}?)\s*(当前使用|目前使用|现为|目前是|现在是|已(?:经)?(?:改为|迁移至|切换到)|计划迁移至|计划使用|不再使用|已停用|\s+(?:(?:currently|now) uses|has (?:migrated|moved|switched) to|is now set to|plans to use|no longer uses)\s+)(.{1,180})$/i;
const phases = (s: string): Phase =>
  /默认值|default/i.test(s)
    ? "default"
    : /计划|plan/i.test(s)
      ? "planned"
      : /停用|废弃|不再|retired|no longer/i.test(s)
        ? "retired"
        : "current";

// Keep environment qualifiers on the subject. A past migration alone
// is not evidence that the original value was retired everywhere.
function parseAssertion(text: string) {
  const label = standalone.exec(text);
  if (label) return { topic: label[2], phase: phases(label[1]), value: label[3] };
  const prose = explicitProse(text);
  if (prose) return prose;
  // A rejected conditional must not become an assertion via the shorter
  // "now uses" form. Keep completed migrations with past timestamps.
  if (
    /\b(?:could|may|should|temporarily|sometimes|when|until|historically|assuming)\b|若|准备|打算|回滚|暂时|也许|建议|已经取消|据说|下学期/i.test(
      text,
    )
  )
    return;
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
    if (fence || row.length > 1200 || /^(?:>|#)/.test(row) || /^(?: {4}|\t)/.test(raw)) continue;
    const plain = row
      .replace(/^[-*]\s+/, "")
      .replace(/\s*\[\^\d+\]$/, "")
      .replace(/[。.！!]$/, "")
      .trim();
    const claim = parseAssertion(plain);
    if (!claim || (row.length > 340 && claim.phase !== "default")) continue;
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
      /[?？。；;|<>]|\[\[|https?:\/\/|(?:^|\s)(?:might|maybe|if|example|probably|previously|unless|formerly|would)\b|是否|可能|假设|例如|示例/i.test(
        phase === "default" || /^(?:Node\.js|Python) minimum$/.test(topic) ? topic + " " + value : plain,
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
        (isZh
          ? { current: "当前", planned: "计划", retired: "已停用", default: "默认值" }[f.phase]
          : f.phase) +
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

// A major-only runtime lower bound can be refined within the same major.
// Never apply prefix matching to ordinary values, minor or patch versions.
function refines(key: string, broad: string, specific: string) {
  return (
    /^(?:node\.js|python) minimum$/.test(key) &&
    /^\d+$/.test(broad) &&
    /^\d+\.\d+(?:\.\d+)?$/.test(specific) &&
    specific.startsWith(broad + ".")
  );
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
      if (earlier.phase === "default" || next.phase === "default")
        return earlier.phase === next.phase && !sameValue;
      if (earlier.phase === "retired") return next.phase === "current" && sameValue;
      if (
        next.phase === "current" &&
        earlier.slug !== slug &&
        (refines(key, earlier.value, next.value) || refines(key, next.value, earlier.value))
      )
        return false;
      return next.phase === "current" ? !sameValue : next.phase === "retired" && sameValue;
    });
    const removed =
      earlier.slug === slug &&
      (earlier.phase === "current" || earlier.phase === "default") &&
      !matches.some((b) => b.phase === earlier.phase);
    if (!clash && !removed) continue;
    conflicts.set(key, {
      id: "state-" + hash(key).slice(0, 12),
      topic: earlier.topic,
      severity: "high",
      sourceRef: earlier.slug,
      existingClaim: describe(earlier),
      newClaim: clash ? describe(clash) : "Assertion removed: " + earlier.phase,
      explanation: "Verify the effective value against [[" + earlier.slug + "]] before publishing.",
    });
  }
  return [...conflicts.values()];
}

export interface LessonInput {
  when?: LessonConditions;
  topic: string;
  solution: string;
  verification: string;
  evidence?: string[];
  code?: string[];
  aliases?: string[];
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
  when?: LessonConditions;
  slug: string;
  topic: string;
  solution: string;
  verification: string;
  agent: string;
  bindings: { slug: string; digest: string }[];
  files: { file: string; digest: string }[];
  regression?: Regression;
  aliases: string[];
  learnedAliases?: BusinessTerm[];
};
function validAlias(s: string) {
  return /^[\p{L}\p{N}][\p{L}\p{N} ._/-]{2,79}$/u.test(s) && safe(s) === s;
}
export function readLesson(p: Source): Lesson | undefined {
  if (!p.tags.includes(LESSON)) return;
  const body = p.body.replace(/\r\n/g, "\n");
  const [, topic, solution, verification, agent] =
    /^# (.+)\n\n- Solution: (.+)\n- Verification: (.+)\n- Agent: (.+)$/m.exec(body) ?? [];
  const parts = body.trim().split("\n## Evidence\n");
  if (parts.length !== 2 || !topic || !solution || !verification || !agent) return;
  const bindings: Lesson["bindings"] = [],
    files: Lesson["files"] = [],
    aliases: string[] = [];
  let when: LessonConditions | undefined;
  let regression: Regression | undefined;
  for (const row of parts[1].trim().split("\n")) {
    const page = /^- \[\[([^\]\n]+)\]\] @ ([a-f0-9]{64})$/.exec(row);
    const file = /^- Code: (.+) @ ([a-f0-9]{64})$/.exec(row);
    const test = /^- Test: (.+) @ ([a-f0-9]{64})$/.exec(row);
    const values = /^- Values: ([a-f0-9]{64})$/.exec(row);
    const call = /^- Call: ([^>]+) -> ([^>]+) @ ([a-f0-9]{64})$/.exec(row);
    const alias = /^- Alias: (.+)$/.exec(row);
    if (page) bindings.push({ slug: page[1], digest: page[2] });
    else if (file) files.push({ file: file[1], digest: file[2] });
    else if (test && !regression) regression = { test: test[1], digest: test[2], calls: [] };
    else if (values && regression && !regression.values) regression.values = values[1];
    else if (call && regression) regression.calls.push({ from: call[1], to: call[2], digest: call[3] });
    else if (row.startsWith("- When: ") && !when) {
      try {
        when = parseConditions(JSON.parse(row.slice(8)));
        if (JSON.stringify(when) !== row.slice(8)) return;
      } catch {
        return;
      }
    } else if (alias && validAlias(alias[1])) aliases.push(alias[1]);
    else return;
  }
  if (bindings.length + files.length < 1 || bindings.length + files.length > 8 || aliases.length > 6) return;
  try {
    when = lessonConditions(solution, when);
  } catch {
    return;
  }
  return {
    ...(when ? { when } : {}),
    slug: p.slug,
    topic: safe(topic),
    solution: safe(solution),
    verification: safe(verification),
    agent: safe(agent),
    regression,
    bindings,
    files,
    aliases,
  };
}

export function proposeLesson(vault: KolvVault, input: LessonInput) {
  return stageLesson(vault, input);
}

export function stageLesson(
  vault: KolvVault,
  input: LessonInput,
  check?: {
    key: string;
    revisions: Map<string, string>;
    regression: Regression;
  },
) {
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
  const when = lessonConditions(solution, input.when);
  const suffix = when ? "-" + hash(JSON.stringify(when)).slice(0, 16) : "";
  const slug = slugify(input.slug ?? "lesson-" + topic + suffix);
  const { evidence = [], code = [], aliases = [] } = input;
  if (
    !Array.isArray(evidence) ||
    !Array.isArray(code) ||
    evidence.length + code.length < 1 ||
    evidence.length + code.length > 8
  )
    throw new Error("Provide 1 to 8 accepted evidence slugs or indexed code files");
  if (
    !Array.isArray(aliases) ||
    aliases.length > 6 ||
    aliases.some((s) => typeof s !== "string" || !validAlias(s))
  )
    throw new Error("Provide up to 6 aliases of 3 to 80 characters");
  const snapshot = vault.knowledge();
  const existing = vault.getPage(slug);
  if (existing && !existing.tags.includes(LESSON)) throw new Error("This slug belongs to an ordinary page");
  if (existing && !sameConditions(readLesson(existing)?.when, when))
    throw new Error("Use a separate lesson slug for different conditions");
  const bindings = [...new Set(evidence)].map((key) => {
    if (typeof key !== "string" || key !== slugify(key) || key === slug)
      throw new Error("Invalid evidence slug");
    const page = vault.getPage(key);
    if (!page || page.tags.includes(LESSON) || snapshot.blocked.has(key))
      throw new Error("Expected a current, accepted evidence page");
    return "- [[" + key + "]] @ " + revision(page);
  });
  if (code.length) {
    const revisionFor = vault.lessonCodeRevision();
    for (const file of new Set(code)) {
      const digest = typeof file === "string" && revisionFor(file);
      if (!digest)
        throw new Error("Expected a unique indexed file or file#function up to 1 MiB with valid syntax");
      if (check && check.revisions.get(file) !== digest) throw new Error("Source changed during the test");
      bindings.push("- Code: " + file + " @ " + digest);
    }
    if (check) {
      const { test, digest, calls } = check.regression;
      if (!matchesRegression(revisionFor, code, check.regression))
        throw new Error("Regression evidence changed during verification. No lesson staged.");
      bindings.push("- Test: " + test + " @ " + digest);
      if (check.regression.values) bindings.push("- Values: " + check.regression.values);
      for (const call of calls)
        bindings.push("- Call: " + call.from + " -> " + call.to + " @ " + call.digest);
    }
  }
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
    ...(when ? ["- When: " + JSON.stringify(when)] : []),
    ...[...new Set(aliases)].map((s) => "- Alias: " + s),
  ].join("\n");
  return vault.stageProposal({
    learningKey: check?.key,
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

export function checkLesson(
  raw: string,
  slug: string,
  pages: WikiPage[],
  blocked: Set<string>,
  revisionFor: CodeRevision,
  original: string,
  verifiedRun = false,
) {
  const { body, meta } = parseFrontmatter(raw);
  const lesson = readLesson({ slug, body, tags: meta.tags ?? [] });
  const before = parseFrontmatter(original);
  const staged = readLesson({ slug, body: before.body, tags: before.meta.tags ?? [] });
  if (
    (verifiedRun && lesson?.verification !== staged?.verification) ||
    JSON.stringify(lesson?.regression) !== JSON.stringify(staged?.regression)
  )
    throw new Error("Preserve the original verification record.");
  if (
    !lesson ||
    !staged ||
    !sameConditions(lesson.when, staged.when) ||
    JSON.stringify(lesson.files) !== JSON.stringify(staged.files) ||
    JSON.stringify(lesson.bindings) !== JSON.stringify(staged.bindings) ||
    !isFresh(lesson, pages, blocked, revisionFor)
  )
    throw new Error("Stale or malformed lesson. Reconfirm its evidence and propose it again.");
}
function matchesRegression(revisionFor: CodeRevision, code: string[], expected: Regression) {
  return JSON.stringify(revisionFor.regression(code, expected.test)) === JSON.stringify(expected);
}
function isFresh(lesson: Lesson, pages: WikiPage[], blocked: Set<string>, revisionFor: CodeRevision) {
  // Older test lessons only recorded a short hash. Rerun learn to establish
  // a full baseline instead of treating today's dependencies as verified.
  if (!lesson.regression && /^lesson-test-[a-f0-9]{20}$/.test(lesson.slug)) return false;
  return (
    lesson.files.every(({ file, digest }) => revisionFor(file) === digest) &&
    (!lesson.regression ||
      matchesRegression(
        revisionFor,
        lesson.files.map((f) => f.file),
        lesson.regression,
      )) &&
    lesson.bindings.every(({ slug, digest }) => {
      const p = pages.find((p) => p.slug === slug);
      return !!p && !p.tags.includes(LESSON) && !blocked.has(slug) && revision(p) === digest;
    })
  );
}

type Topic = {
  topic: string;
  status: Phase | "conflict" | "review";
  current?: string;
  defaultValue?: string;
  planned: string[];
  fulfilled: string[];
  retired: string[];
  evidence: Evidence[];
  sources: number;
};
function unique(items: Evidence[]) {
  return [...new Map(items.map((e) => [normalize(e.value), e.value])).values()];
}

export function knowledgeState(
  pages: WikiPage[],
  pending: ReviewProposal[],
  missing: Set<string>,
  revisionFor: CodeRevision,
) {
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
    const asserted = entries.filter((e) => e.phase === "current");
    const current = asserted.filter(
      (e) => !/^\d+$/.test(e.value) || !asserted.some((other) => refines(key, e.value, other.value)),
    );
    const values = unique(current);
    const defaults = unique(entries.filter((e) => e.phase === "default"));
    const retired = unique(entries.filter((e) => e.phase === "retired"));
    const targets = unique(entries.filter((e) => e.phase === "planned"));
    const planned = targets.filter(
      (v) => ![...values, ...retired].some((s) => normalize(s) === normalize(v)),
    );
    const conflict =
      defaults.length > 1 ||
      values.length > 1 ||
      retired.some((v) => values.some((s) => normalize(v) === normalize(s)));
    const status = reviewing.has(key)
      ? "review"
      : conflict
        ? "conflict"
        : values.length
          ? "current"
          : defaults.length
            ? "default"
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
      defaultValue: status === "default" || status === "current" ? defaults[0] : undefined,
      planned,
      fulfilled,
      retired,
      evidence,
      sources,
    });
  }
  const lessons: Lesson[] = [];
  const terms = pages.some((p) => p.tags.includes(LESSON)) ? businessTerms(pages, blocked) : [];
  const byName = new Map<string, BusinessTerm[]>();
  const meanings = new Map<string, Set<string>>();
  for (const t of terms) {
    const name = normalize(t.name),
      alias = normalize(t.alias);
    if (!byName.has(name)) byName.set(name, []);
    if (!meanings.has(alias)) meanings.set(alias, new Set());
    meanings.get(alias)!.add(name);
    byName.get(name)!.push(t);
  }
  const disputedAliases = new Set<string>();
  const knownAliases = new Set(meanings.keys());
  const stale: Pick<Lesson, "slug" | "topic" | "aliases" | "when" | "files">[] = [];
  for (const p of pages.filter((p) => p.tags.includes(LESSON))) {
    const lesson = readLesson(p);
    if (lesson) {
      const keys = [lesson.topic, ...lesson.files.map((f) => f.file.split("#")[1]).filter(Boolean)];
      const aliases = new Set(lesson.aliases.map(normalize));
      for (const alias of aliases) knownAliases.add(alias);
      for (const key of keys) {
        for (const term of byName.get(normalize(key)) ?? []) {
          const alias = normalize(term.alias);
          if (meanings.get(alias)!.size > 1) {
            disputedAliases.add(alias);
            continue;
          }
          if (aliases.has(alias) || aliases.size >= 6) continue;
          aliases.add(alias);
          (lesson.learnedAliases ??= []).push(term);
          lesson.aliases.push(term.alias);
        }
      }
    }
    if (lesson && !blocked.has(p.slug) && isFresh(lesson, pages, blocked, revisionFor)) lessons.push(lesson);
    else {
      blocked.add(p.slug);
      stale.push({
        slug: p.slug,
        topic: p.title,
        when: lesson?.when,
        aliases: lesson?.aliases ?? [],
        files: lesson?.files ?? [],
      });
    }
  }
  const { symbols, locations } = revisionFor;
  return { topics, lessons, stale, blocked, disputedAliases, knownAliases, symbols, locations };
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
  if (q === t) return true;
  // Short segments in a compound identifier distinguish e.g. B-R001 from C-R001.
  if (/\b[a-z0-9]+(?:[-./][a-z0-9]+)+\b/.test(t)) return contains(q, t);
  if (t.length >= 2 && contains(q, t)) return true;
  if (q.length >= 3 && contains(t, q)) return true;
  const words = (s: string): string[] => s.match(/[a-z0-9_]{3,}|[\p{Script=Han}]{2,}/gu) ?? [];
  const keys = words(t);
  return keys.length >= 2 && keys.every((k) => words(q).includes(k));
}

// Match complete, case-sensitive identifiers. Look up names against *all*
// accepted declarations, including those that have no lesson.
function references(state: KnowledgeState, subject: string, bindings: Set<string>) {
  const found = new Set<string>();
  const names = new Set<string>();
  for (const binding of bindings) {
    const symbol = binding.slice(binding.indexOf("#") + 1);
    names.add(symbol);
    names.add(symbol.split(".").at(-1)!);
  }
  const normalized = new Set([...names].map(normalize));
  let ambiguous = false;
  const words = subject.match(/[\w$./#-]+/g) ?? [];
  for (const token of words) {
    const word = token.endsWith(".") ? token.slice(0, -1) : token;
    if (bindings.has(word)) {
      found.add(word);
      continue;
    }
    if (word.includes("#")) {
      // A wrong file must not fall back to a matching topic or alias.
      if (names.has(word.slice(word.indexOf("#") + 1))) ambiguous = true;
      continue;
    }
    if (!names.has(word)) {
      // Reject another owner of a topic that is also a method name.
      if (word.includes(".") && names.has(word.split(".").at(-1)!) && !normalized.has(normalize(word)))
        ambiguous = true;
      continue;
    }
    const file = state.symbols.get(word);
    if (file === null) ambiguous = true;
    if (!word.includes(".") && (word.length < 5 || !/[_$]|[a-z][A-Z]/.test(word))) continue;
    if (file && bindings.has(file)) found.add(file);
  }
  return { found, ambiguous: ambiguous || found.size > 1 };
}

export function recall(state: KnowledgeState, task: string, when?: LessonConditions) {
  const query = lessonQuery(task, when);
  const { subject } = query;
  const topics = state.topics.filter((t) => relevant(subject, t.topic)).slice(0, 8);
  // Matching a fragment, or merely sharing a source page, never establishes
  // the subject of a lesson. Include stale records when resolving collisions.
  const all = [...state.lessons, ...state.stale];
  const names = new Set(all.map((l) => normalize(l.topic)));
  const terms = matchedTerms(subject, new Set([...names, ...state.knownAliases]));
  const matchesAlias = (a: string) => terms.has(normalize(a));
  const named = all.filter((l) => matchesAlias(l.topic));
  const byAlias = all.filter((l) => l.aliases.some(matchesAlias));
  const exact = named.filter((l) => normalize(l.topic) === normalize(subject));
  const bindings = new Set(all.flatMap((l) => l.files.map((f) => f.file).filter((f) => f.includes("#"))));
  const refs = references(state, subject, bindings);
  const byCode = all.filter((l) => l.files.some((f) => refs.found.has(f.file)));
  const identified = exact.length ? exact : [...new Set([...named, ...byAlias, ...byCode])];
  // A condition for another binding of the same topic cannot override
  // the explicit source reference in this task.
  const candidates = byCode.length ? identified.filter((l) => byCode.includes(l)) : identified;
  const ambiguous =
    refs.ambiguous ||
    (byCode.length > 0 && !candidates.length) ||
    (!exact.length &&
      (new Set(identified.map((l) => normalize(l.topic))).size > 1 ||
        [...state.disputedAliases].some(matchesAlias)));
  const exactSubject =
    exact.length ||
    byAlias.some((l) => l.aliases.some((a) => normalize(a) === normalize(subject))) ||
    refs.found.has(subject) ||
    refs.found.has(state.symbols.get(subject) ?? "");
  const actual = query.requireExact && !exactSubject ? null : query.actual;
  // Code by itself identifies a place to look. Reuse by code requires a
  // verified condition as well, even if there is only one unscoped lesson.
  const scoped = identified.some((l) => l.when) || !(named.length || byAlias.length);
  const matches = candidates.filter((l) => (!scoped || !!l.when) && sameConditions(l.when, actual));
  const collision = matches.length > 1;
  const selected = !ambiguous && !collision ? matches[0]?.slug : undefined;
  const withheld = !ambiguous && !collision && candidates.length && !selected;
  // A hint must be the same, single, live function across every possible
  // scope. A stale candidate or multiple bindings suppresses the hint.
  const binding = candidates[0]?.files[0]?.file;
  const sourceHint =
    withheld &&
    binding &&
    candidates.every((l) => "solution" in l && l.files.length === 1 && l.files[0].file === binding)
      ? state.locations.get(binding)
      : undefined;
  const lessons = state.lessons
    .filter((l) => l.slug === selected)
    .map(({ bindings, files, aliases, learnedAliases, regression, ...lesson }) => ({
      ...lesson,
      ...(regression ? { calls: regression.calls.map(({ from, to }) => ({ from, to })) } : {}),
      ...(learnedAliases ? { learnedAliases: learnedAliases.filter((t) => matchesAlias(t.alias)) } : {}),
      evidence: bindings.map((b) => b.slug),
      ...(files.length ? { code: files.map((f) => f.file) } : {}),
      ...(aliases.length ? { aliases } : {}),
    }));
  const stale = state.stale.filter((l) => l.slug === selected).map(({ slug, topic }) => ({ slug, topic }));
  return {
    topics,
    lessons,
    stale,
    ...(ambiguous || collision ? { ambiguousAlias: true } : {}),
    ...(withheld
      ? {
          conditionMismatch: true,
          ...(sourceHint ? { sourceHint } : {}),
          requiredKeys: [...new Set(candidates.flatMap((l) => Object.keys(l.when ?? {})))].sort(),
        }
      : {}),
  };
}

export interface RecallOptions {
  when?: LessonConditions;
  details?: boolean;
}

type FullRecall = ReturnType<typeof recall> & {
  observationId?: string;
  past: (Evidence & { changedBy: string; proposedAt: string })[];
};
type RecallChannel = "api" | "cli" | "mcp" | "web";
type BriefRecall = Omit<FullRecall, "lessons" | "past"> & {
  lessons: { solution: string; code?: string[]; evidence?: string[] }[];
};

export function recallKnowledge(
  vault: KolvVault,
  task: string,
  channel: RecallChannel,
  options: RecallOptions & { details: true },
): FullRecall;
export function recallKnowledge(
  vault: KolvVault,
  task: string,
  channel?: RecallChannel,
  options?: RecallOptions & { details?: false },
): BriefRecall;
export function recallKnowledge(
  vault: KolvVault,
  task: string,
  channel: RecallChannel,
  options: RecallOptions,
): BriefRecall | FullRecall;
export function recallKnowledge(
  vault: KolvVault,
  task: string,
  channel: RecallChannel = "api",
  options: RecallOptions = {},
): BriefRecall | FullRecall {
  vault.refreshIfStale();
  const report = recall(vault.knowledge(), task, options.when);
  const observationId = recordLookup(vault.rootDir, channel, task, report, options.when);
  const receipt = observationId ? { observationId } : {};
  if (!options.details) {
    const lessons = report.lessons.map(({ solution, code, evidence }) => ({
      solution,
      ...(code ? { code } : {}),
      ...(evidence.length ? { evidence } : {}),
    }));
    return { ...report, lessons, ...receipt };
  }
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
  return { ...report, past, ...receipt };
}

export function knowledgeLines(report: ReturnType<typeof recall>, zh: boolean, details = false) {
  const lines: string[] = [];
  if (report.conditionMismatch) {
    const keys = report.requiredKeys?.join(", ");
    const hint = report.sourceHint;
    lines.push(
      (hint && !keys
        ? zh
          ? "仅匹配源码，请核对经验主题。"
          : "Source match only. Check the lesson topic."
        : zh
          ? "适用条件未确认，请核对源码。"
          : "Conditions not verified. Check the source.") +
        (keys ? " (" + keys + ")" : "") +
        (hint ? " " + hint.file + ":" + hint.line + " " + hint.symbol : ""),
    );
  }
  if (report.ambiguousAlias)
    lines.push(
      zh
        ? "经验或函数有歧义，请核对完整主题或路径。"
        : "Ambiguous lesson or function. Check the full topic or path.",
    );
  for (const t of report.topics) {
    const cite = (e: Evidence) => "[[" + e.slug + "]] L" + e.line;
    const refs = [
      ...new Set(
        t.evidence
          .filter((e) => !t.current || (e.phase === "current" && normalize(e.value) === normalize(t.current)))
          .map(cite),
      ),
    ]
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
      const coarse = t.evidence.find(
        (e) => e.phase === "current" && refines(normalize(t.topic), e.value, t.current!),
      );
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
          (coarse
            ? (zh ? " · 另一个来源仅写主版本 " : " · Major only ") + coarse.value + " " + cite(coarse)
            : "") +
          (plan ? (zh ? " · 与计划一致 " : " · Matches plan ") + cite(plan) : ""),
      );
    }
    if (t.defaultValue) {
      const source = t.evidence.find((e) => e.phase === "default")!;
      lines.push(
        (zh ? "文档默认值（实际配置待核实） " : "Documented default (verify deployment) ") +
          t.topic +
          " = " +
          t.defaultValue +
          " " +
          cite(source),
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
        lesson.solution +
        (details
          ? (zh ? " · 验证 " : " · Verified by ") + lesson.verification + " [[" + lesson.slug + "]]"
          : "") +
        " ← " +
        [
          ...lesson.evidence.map((s) => "[[" + s + "]]"),
          ...(lesson.code ?? []),
          ...(lesson.learnedAliases ?? []).map((t) => t.alias + " [[" + t.slug + "]] L" + t.line),
        ].join(" "),
    );
  return lines;
}
