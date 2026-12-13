import { redactSecrets } from "./memory-distiller.js";
import { LOCATION_TAG } from "./source-locations.js";
import type { WikiPage } from "./types.js";

export type BusinessTerm = { name: string; alias: string; slug: string; line: number };
type Definition = Omit<BusinessTerm, "slug">;
export const termKey = (s: string) => s.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();

function safeName(s: string) {
  return (
    /^[\p{L}\p{N}_][\p{L}\p{N} ._/()（）—:：,，、-]{2,79}$/u.test(s) &&
    !/(?:secret|password|token|credential|api[-_ ]?key|密码|密钥|例如|示例|可能|计划|不再|禁止|已废弃|暂称|如果|\b(?:e\.g|example|if|might|formerly|not|deprecated|planned|proposed|previously)\b)/iu.test(
      s,
    ) &&
    !/^[\d ._-]+$|[A-Za-z0-9_-]{32,}/.test(s) &&
    redactSecrets(s) === s
  );
}

// Extract only explicit equations. Adjacent words and ordinary parenthetical
// comments are deliberately insufficient evidence of a synonym.
export function definitions(text: string): Definition[] {
  const result: Definition[] = [];
  let fence = "";
  for (const [i, raw] of text.slice(0, 100_000).split(/\r?\n/).entries()) {
    const row = raw.trim();
    const marker = /^(\x60{3,}|~{3,})/.exec(row)?.[1];
    if (marker) {
      if (!fence) fence = marker;
      else if (row.startsWith(fence) && /^(\x60+|~+)$/.test(row)) fence = "";
      continue;
    }
    if (fence || !row || row.length > 260 || /^(?: {4}|\t)/.test(raw)) continue;
    const plain = row.replace(/^(?:[-*]|#{1,6})\s+/, "").replace(/[。. ]+$/u, "");
    const pair = /^(.{1,82}?)\s*[（(]([^()（）]{1,82})[）)]$/u.exec(plain);
    const explicit =
      /^(.{1,82}?)[,，]?\s*(?:又称|也叫|简称|俗称|\s+(?:aka|also known as|also called|short for)\s+)(.{1,82})$/iu.exec(
        plain,
      );
    const m = pair ?? explicit;
    if (!m) continue;
    const name = m[1].trim().replace(/^\x60(.+)\x60$/, "$1");
    const alias = m[2].trim().replace(/^\x60(.+)\x60$/, "$1");
    if (!safeName(name) || !safeName(alias) || termKey(name) === termKey(alias)) continue;
    if (pair) {
      const han = (s: string) => /\p{Script=Han}/u.test(s);
      const technical = (s: string) => /^[a-z_][a-z0-9 ._/-]*$/i.test(s);
      if (!((han(name) && technical(alias)) || (han(alias) && technical(name)))) continue;
      result.push({ name: alias, alias: name, line: i + 1 });
    }
    result.push({ name, alias, line: i + 1 });
    if (result.length >= 64) break;
  }
  return result;
}

// An arbitrary source/target list could be graph edges, migrations, etc.
// Accept this schema only in explicitly named glossary files.
export function isGlossaryFile(name: string) {
  return /^(?:glossary|术语表)(?:[._-][\w-]+)*\.json$/i.test(name);
}

function glossaryJson(text: string): Definition[] {
  if (text.length > 200_000) return [];
  let rows: unknown;
  try {
    rows = JSON.parse(text);
  } catch {
    return [];
  }
  if (!Array.isArray(rows) || rows.length > 2048) return [];
  const lines: number[] = [];
  for (const [i, row] of text.split("\n").entries())
    for (const _ of row.matchAll(/"source"\s*:/g)) lines.push(i + 1);
  if (rows.length !== lines.length) return [];
  const result: Definition[] = [];
  for (const [i, row] of rows.entries()) {
    if (typeof row?.source !== "string" || typeof row?.target !== "string" || Object.keys(row).length !== 2)
      return [];
    const name = row.source.trim(),
      alias = row.target.trim();
    if (safeName(name) && safeName(alias) && termKey(name) !== termKey(alias))
      result.push({ name, alias, line: lines[i] });
  }
  return result;
}

export function termSection(text: string, zh: boolean, filename: string) {
  const entries = isGlossaryFile(filename) ? glossaryJson(text) : definitions(text);
  return entries.length
    ? [
        zh ? "## 业务术语与来源行" : "## Business terms and source lines",
        "",
        ...entries.map((t) => "- [L" + t.line + "] " + t.name + " = " + t.alias),
      ].join("\n")
    : "";
}

export function businessTerms(pages: WikiPage[], blocked: Set<string>): BusinessTerm[] {
  const result: BusinessTerm[] = [];
  for (const p of pages) {
    if (blocked.has(p.slug) || p.tags.includes("kolv-lesson") || p.tags.includes(LOCATION_TAG)) continue;
    // Generated summaries can lose indentation or quote examples. Only trust
    // their dedicated section, which is visible in the source review diff.
    if (p.sourceRevision || /^## (?:Key Takeaways|核心要点)$/m.test(p.body)) {
      const section =
        p.body.split(/^## (?:业务术语与来源行|Business terms and source lines)\s*$/m)[1]?.split(/^## /m)[0] ??
        "";
      for (const row of section.split("\n").slice(0, 2050)) {
        const m = /^- \[L([1-9]\d{0,6})\] (.{3,80}) = (.{3,80})$/.exec(row);
        if (m && safeName(m[2]) && safeName(m[3]))
          result.push({ slug: p.slug, name: m[2], alias: m[3], line: Number(m[1]) });
      }
    } else if (!p.tags.includes("codebase") && !p.tags.includes("module")) {
      for (const t of definitions(p.body)) result.push({ ...t, slug: p.slug });
    }
  }
  return result;
}

// A longer glossary term covers the short term inside it, even when the
// longer term has no lesson yet. Two separate mentions remain ambiguous.
export function matchedTerms(query: string, known: Set<string>) {
  const text = termKey(query);
  const spans: { start: number; end: number; term: string }[] = [];
  for (const term of known) {
    for (let i = text.indexOf(term); i >= 0; i = text.indexOf(term, i + 1)) {
      if (/^[a-z0-9_]/.test(term) && /[a-z0-9_]/.test(text.charAt(i - 1))) continue;
      if (/[a-z0-9_]$/.test(term) && /[a-z0-9_]/.test(text.charAt(i + term.length))) continue;
      // A compound ID must be complete, including short prefix/suffix segments.
      if (/[a-z0-9][./-][a-z0-9]/.test(term) && (
        /[a-z0-9_][./-]$/.test(text.slice(Math.max(0, i - 2), i)) ||
        /^[./-][a-z0-9_]/.test(text.slice(i + term.length, i + term.length + 2))
      )) continue;
      if (spans.length >= 4096) return new Set<string>();
      spans.push({ start: i, end: i + term.length, term });
    }
  }
  const matches = new Set<string>();
  let end = -1;
  for (const span of spans.sort((a, b) => a.start - b.start || b.end - a.end)) {
    if (span.end <= end) continue;
    matches.add(span.term);
    end = span.end;
  }
  return matches;
}
