import { isNonProductionFile } from "./language-profiles.js";
import type { WikiPage } from "./types.js";

export const LOCATION_TAG = "kolv-source-locations";
export const MAX_SOURCE_LOCATIONS = 2048;
const MAX_PER_FILE = 96;
const MAX_REFERENCES = 8;

const CONCEPTS = [
  ["check", "verify", "verified", "verification", "validate", "validated", "validation", "assert", "检查", "验证", "校验", "校对"],
  ["parse", "parser", "parsing", "解析"], ["format", "formatter", "格式化"],
  ["read", "load", "读取", "加载"], ["write", "save", "persist", "保存", "写入", "持久化"],
  ["create", "创建", "新建"], ["delete", "remove", "删除", "移除"], ["update", "更新", "修改"],
  ["search", "find", "lookup", "搜索", "检索", "查找"], ["filter", "过滤"],
  ["auth", "authenticate", "authentication", "鉴权", "认证"], ["login", "登录"],
  ["user", "用户"], ["request", "请求"], ["response", "响应"], ["session", "会话"],
  ["redact", "redaction", "redacted", "scrub", "mask", "masking", "脱敏", "打码", "遮蔽"],
  ["upload", "上传"], ["download", "下载"], ["cache", "cached", "缓存"], ["file", "文件"],
  ["config", "configuration", "配置"], ["record", "记录"], ["transaction", "事务"],
  ["commit", "提交"], ["rollback", "restore", "restored", "revert", "undo", "恢复", "回退", "回滚", "还原"],
  ["previous", "old", "prior", "上次", "旧"], ["install", "installer", "installation", "installed", "安装"],
  ["fail", "fails", "failure", "failed", "error", "失败", "错误"], ["retry", "重试"], ["timeout", "超时"],
  ["task", "任务"], ["skill", "技能"], ["evidence", "证据"], ["chain", "链"], ["hash", "哈希"],
  ["lock", "locked", "locking", "锁"], ["text", "paragraph", "文本", "文字", "段落"],
  ["preserve", "preserved", "unchanged", "保留", "保持", "原样"],
];
const aliases = new Map(CONCEPTS.flatMap((group) => group.map((word) => [word, group[0]] as const)));
const stopWords = new Set([
  "the", "and", "from", "what", "where", "which", "when", "how", "this", "that", "are", "was", "does", "do", "we",
  "is", "in", "to", "on", "of", "an", "if", "at", "by", "it", "can", "with", "for", "function", "method", "code", "implementation",
]);

function terms(identifier: string): string[] {
  const words = identifier.replace(/([a-z\d])([A-Z])/g, "$1 $2").replace(/([A-Z])([A-Z][a-z])/g, "$1 $2");
  return (words.toLowerCase().match(/[a-z][a-z\d]+/g) ?? []).map((word) =>
    aliases.get(word) ?? (word.length > 3 && word.endsWith("s") && !word.endsWith("ss") && !stopWords.has(word) ? word.slice(0, -1) : word)
  );
}

export function isLocationSource(file: string): boolean {
  return /^[\p{L}\p{N}_@+./ -]{1,180}$/u.test(file) && !/(^|\/)\.|\.(?:min|generated|d)\./i.test(file)
    && /\.(?:[jt]sx?|[mc]js|py|go|rs)$/i.test(file) && !isNonProductionFile(file);
}

function declaration(text: string, ext: string, inClass: boolean): string | undefined {
  if (ext === ".py") return /^(?:async\s+)?def\s+([A-Za-z_]\w*)\s*\(/.exec(text)?.[1];
  if (ext === ".go") return /^func\s+(?:\([^)]*\)\s*)?([A-Za-z_]\w*)\s*[(\[]/.exec(text)?.[1];
  if (ext === ".rs") return /^(?:pub(?:\([^)]*\))?\s+)?(?:async\s+)?(?:unsafe\s+)?fn\s+(\w+)/.exec(text)?.[1];
  const js = text.replace(/^(?:export\s+)?(?:default\s+)?(?:async\s+)?/, "");
  const name = /^function\b\s*\*?\s*([\w$]+)/.exec(js)?.[1]
    ?? /^(?:const|let|var)\s+([\w$]+)\s*=\s*(?:async\s+)?(?:function\b|(?:\([^)]*\)|[\w$]+)\s*(?::[^=]+)?=>)/.exec(js)?.[1];
  if (name || !inClass) return name;
  return /^(?:(?:public|private|protected|static|async|override|get|set)\s+)*(#?[\w$]+)\s*\([^)]*\)\s*(?::[^;]+)?\{/.exec(js)?.[1];
}

function references(lines: string[], start: number, indent: number, symbol: string): string[] {
  const declared = new Set(terms(symbol));
  const declarationName = symbol.split(".").pop();
  const seen = new Map<string, { line: number; weight: number }>();
  for (let index = start; index < Math.min(start + 96, lines.length) && seen.size < 48; index++) {
    const line = lines[index];
    const text = line.trimStart();
    if (!text) continue;
    if (index > start && line.length - text.length <= indent && !text.startsWith(")")) break;
    for (const match of text.slice(0, 512).matchAll(/\b([A-Za-z_]\w*(?:\.[A-Za-z_]\w*)?)([ \t]*\()?/g)) {
      const name = match[1];
      if (name === declarationName || seen.has(name) || name.length > 64 || /^(?:if|for|while|catch|switch|return|def|function)$/.test(name)) continue;
      if (!match[2] && !aliases.has(name)) continue;
      const novel = terms(name).filter((term) => aliases.has(term) && !declared.has(term));
      const weight = novel.length * 3 + Number(!!match[2]) + Number(name.includes("."));
      seen.set(name, { line: index + 1, weight });
    }
  }
  return Array.from(seen).sort((left, right) => right[1].weight - left[1].weight).slice(0, MAX_REFERENCES)
    .map(([name, ref]) => `L${ref.line} \`${name}\``);
}

export function collectSourceLocations(rows: string[], file: string, ext: string, clean: string): void {
  const lines = clean.split(/\r?\n/);
  const limit = Math.min(MAX_SOURCE_LOCATIONS, rows.length + MAX_PER_FILE);
  let owner: { name: string; indent: number } | undefined;
  for (let index = 0; index < lines.length && rows.length < limit; index++) {
    const line = lines[index];
    const text = line.trimStart();
    if (!text) continue;
    const indent = line.length - text.length;
    if (owner && indent <= owner.indent) owner = undefined;
    if (text.length > 512) continue;
    const className = /^(?:export\s+)?(?:default\s+)?(?:abstract\s+)?class\s+([\w$]{1,64})\b/.exec(text)?.[1];
    if (className) {
      owner = { name: className, indent };
      continue;
    }
    const name = declaration(text, ext, !!owner);
    if (!name || name.length > 80 || /^(if|while|for|switch|catch)$/.test(name)) continue;
    const symbol = owner ? `${owner.name}.${name}` : name;
    rows.push([`- \`${file}:${index + 1}\``, `\`${symbol}\``, ...references(lines, index, indent, symbol)].join(" · "));
  }
}

function queryTerms(task: string): Set<string> {
  const words = terms(task.replace(/\broll(?:ed|s)?\s+back\b/gi, "rollback"));
  const query = new Set(words.filter((word) => !stopWords.has(word)).slice(0, 32));
  for (const [alias, concept] of aliases) {
    if (/\p{Script=Han}/u.test(alias) && task.includes(alias)) query.add(concept);
  }
  return query;
}

interface LocationMatch {
  page: WikiPage;
  declaration: string;
  name: string;
  qualified: string;
  file: string;
  references: Array<{ fragment: string; name: string; line: number; matches: string[]; weight: number }>;
  score: number;
}

function sourcePriority(file: string): number {
  return 2 * Number(/(?:^|\/)(?:src|sources?)\//i.test(file)) + Number(/\.tsx?$/i.test(file));
}

export function matchSourceLocations(pages: WikiPage[], task: string): WikiPage[] {
  if (!pages.length || /入门|上手|快速开始|启动命令|安装命令|\b(?:getting started|quick\s*start|onboarding|startup commands?)\b/i.test(task)) return [];
  const query = queryTerms(task.slice(0, 512));
  if (!query.size) return [];
  const identifiers = new Set(task.slice(0, 512).toLowerCase().match(/[\w$]+/g));
  const hits: LocationMatch[] = [];
  for (const page of pages) {
    for (const row of page.body.slice(0, 2_000_000).split("\n", MAX_SOURCE_LOCATIONS + 8)) {
      if (!row.startsWith("- `") || row.length > 1024) continue;
      const [location, symbol, ...fragments] = row.split(" · ");
      const file = /^- `([^`]+):\d+`$/.exec(location)?.[1];
      const qualified = /^`([\w$#.]+)`$/.exec(symbol)?.[1];
      if (!file || !qualified || !isLocationSource(file)) continue;
      const names = qualified.split(".");
      const name = names.pop()!;
      const primary = terms(name);
      const owner = terms(names.join("."));
      const path = terms(file.replace(/\.\w+$/, ""));
      const refs = fragments.slice(0, MAX_REFERENCES).flatMap((fragment) => {
        const match = /^L(\d+) `([\w$.]+)`$/.exec(fragment);
        if (!match) return [];
        const identifier = match[2];
        const matches = terms(identifier).filter((word) => query.has(word));
        const novel = matches.filter((word) => !primary.includes(word) && !owner.includes(word));
        const weight = novel.length * 4 + matches.length + Number(identifier.includes(".")) - Number(/(?:Error|Exception)$/.test(identifier));
        return [{ fragment, name: identifier.split(".").pop()!, line: Number(match[1]), matches, weight }];
      });
      const nearby = new Set(refs.flatMap((ref) => ref.matches));
      const exact = identifiers.has(name.toLowerCase());
      let score = exact ? 6 : 0;
      if (nearby.size > 1 && refs.some((ref) => new Set(ref.matches).size > 1)) score += 3;
      for (const word of query) {
        if (primary.includes(word)) score += 8;
        else if (owner.includes(word)) score += 5;
        else if (nearby.has(word)) score += 3;
        else if (path.includes(word)) score += 2;
      }
      if (score < 5) continue;
      score -= Math.min(2, primary.filter((word) => !query.has(word)).length * 0.5);
      hits.push({ page, name, qualified, file, score, declaration: `${location} · ${symbol}`, references: refs });
    }
  }
  hits.sort((left, right) => right.score - left.score || sourcePriority(right.file) - sourcePriority(left.file));
  const best = hits[0];
  const wantsCode = /哪里|哪[个里]|实现|函数|方法|定位|源码|\b(?:where|which|function|method|implementation)\b/i.test(task);
  if (!best || best.score < (wantsCode ? 7 : 8)) return [];
  const related = (hit: LocationMatch) => hit.page === best.page && hit.references.some((ref) => ref.name === best.name);
  const typed = new Set<string>();
  const matches = hits.filter((hit) => {
    if (hit.score < best.score * 0.6 && !related(hit)) return false;
    const key = `${hit.page.slug}:${hit.qualified}`;
    if (/\.tsx?$/i.test(hit.file)) typed.add(key);
    return !(/\.[cm]?jsx?$/i.test(hit.file) && typed.has(key));
  }).slice(0, 5);
  const blocks = new Map<WikiPage, string[]>();
  for (const hit of matches) {
    const refs = hit.references.filter((ref) => ref.matches.length || ref.name === best.name)
      .sort((left, right) => right.weight - left.weight).slice(0, 4).sort((left, right) => left.line - right.line);
    const rows = blocks.get(hit.page) ?? [];
    rows.push([hit.declaration, ...refs.map((ref) => ref.fragment)].join(" · "));
    blocks.set(hit.page, rows);
  }
  return Array.from(blocks, ([page, rows]) => ({ ...page, summary: "", body: rows.join("\n") }));
}
