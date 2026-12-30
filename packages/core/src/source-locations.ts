import { withoutMediaTypes, aliases, operationTerms, queryTerms, stopWords, terms } from "./source-terms.js";
import { isNonProductionFile } from "./language-profiles.js";
import type { WikiPage } from "./types.js";

export const LOCATION_TAG = "kolv-source-locations";
export const MAX_SOURCE_LOCATIONS = 2048;
// Paths are cheaper than declarations and have their own budget.
export const MAX_FILE_PATHS = 4096;
export const MAX_DECLARATIONS_PER_FILE = 256;
const MAX_REFERENCES = 8;

export function isLocationSource(file: string): boolean {
  return /^[\p{L}\p{N}_@+./ -]{1,180}$/u.test(file) && !/(^|\/)\.|\.(?:min|generated|d)\./i.test(file)
    && /\.(?:[jt]sx?|[mc][jt]s|py|go|rs)$/i.test(file) && !isNonProductionFile(file);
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
  const seen = new Map<string, { line: number; weight: number; assigned: boolean }>();
  for (let index = start; index < Math.min(start + 96, lines.length) && seen.size < 48; index++) {
    const line = lines[index];
    const text = line.trimStart();
    if (!text) continue;
    if (index > start && line.length - text.length <= indent && !text.startsWith(")")) break;
    for (const match of text.slice(0, 512).matchAll(/\b([A-Za-z_]\w*(?:\.[A-Za-z_]\w*)?)([ \t]*\()?/g)) {
      const name = match[1];
      if (name === declarationName || seen.has(name) || name.length > 64 || /^(?:if|for|while|catch|switch|return|def|function)$/.test(name)) continue;
      if (/password|passwd|secret|credential|api_?key/i.test(name)) continue;
      if (!match[2] && !aliases.has(name) && !aliases.has(name.replace(/s$/, "")) && !/[a-z]_[a-z]|[a-z][A-Z]|\./.test(name)) continue;
      const novel = terms(name).filter((term) => aliases.has(term) && !declared.has(term));
      const weight = novel.length * 3 + Number(!!match[2]) + Number(name.includes(".")) + Number(name.includes("_"));
      // Distinguish a value computed here from a property being read elsewhere.
      const assigned = !name.includes(".") && /^(?:(?:const|let|var|val)\s+)?$/.test(text.slice(0, match.index)) &&
        /^\s*(?::=|=(?![=>]))/.test(text.slice(match.index + name.length));
      seen.set(name, { line: index + 1, weight: weight + (assigned && novel.length > 1 ? 3 : 0), assigned });
    }
  }
  return Array.from(seen).sort((left, right) => right[1].weight - left[1].weight).slice(0, MAX_REFERENCES)
    .map(([name, ref]) => `L${ref.line} \`${name}\`${ref.assigned ? " =" : ""}`);
}

// A documentation summary can describe an operation absent from the function name.
// Retain only canonical vocabulary terms. Never place prose or examples in the index.
export function documentationSummary(lines: string[], index: number, ext: string): string {
  const summary: string[] = [];
  if (ext === ".py") {
    let i = index;
    for (; i < Math.min(lines.length, index + 12); i++) {
      const signature = lines[i].slice(0, 512);
      if (i > index && /^\s*(?:async\s+)?(?:def|class)\s/.test(signature)) return "";
      if (/\)\s*(?:->[^#]*?)?:/.test(signature)) break;
    }
    if (i >= lines.length || i >= index + 12 || !/:\s*(?:#.*)?$/.test(lines[i])) return "";
    const start = i + 1;
    const quote = /^\s+[ru]?("""|''')/i.exec(lines[start] ?? "")?.[1];
    if (!quote) return "";
    for (let n = start; n < Math.min(start + 5, lines.length); n++) {
      const line: string = n === start ? lines[n].slice(lines[n].indexOf(quote) + 3) : lines[n];
      if ((!line.trim() && n > start) || /^\s*(?:>>>|:|@|Examples?\b)/i.test(line)) break;
      summary.push(line.split(quote, 1)[0].slice(0, 300));
      if (line.includes(quote)) break;
    }
  } else if (/\*\/\s*$/.test(lines[index - 1] ?? "")) {
    for (let n = index - 1; n >= Math.max(0, index - 40); n--) {
      const line = lines[n].trim();
      if (line.startsWith("/*")) {
        if (line.startsWith("/**") || line.startsWith("/*!")) {
          const block = lines.slice(n, Math.min(index, n + 8));
          const synopsis = block.find(line => /^\s*\*\s*@summary\s+/.test(line));
          if (synopsis) summary.push(synopsis.split("@summary")[1]);
          else summary.push(...block);
        }
        break;
      }
      if (!line.startsWith("*")) break;
    }
  } else {
    for (let n = index - 1; n >= Math.max(0, index - 6) && /^\s*\/\//.test(lines[n]); n--) {
      summary.unshift(lines[n]);
    }
  }
  if (!summary.length) return "";
  const prose = summary.join("\n").slice(0, 512).split(/@|>>>|```|\n\s*\*?\s*\n|\bexamples?\s*:/i, 1)[0];
  return prose.replace(/^[ \t]*[/*]+/gm, "").replace(/\s+/g, " ").trim();
}

export function collectSourceLocations(rows: string[], file: string, ext: string, clean: string, source?: string): void {
  const lines = clean.split(/\r?\n/);
  const raw = source?.split(/\r?\n/);
  const exported = new Set<string>();
  if (/\.[cm]?js$/.test(ext)) {
    for (const match of clean.matchAll(/^[ \t]*(?:module\.exports[ \t]*=[ \t]*|export[ \t]+default[ \t]+)([\w$]+)[ \t]*;?[ \t]*$/gm)) {
      exported.add(match[1]);
    }
  }
  const limit = Math.min(MAX_SOURCE_LOCATIONS, rows.length + MAX_DECLARATIONS_PER_FILE);
  const owners: { name: string; indent: number }[] = [];
  for (let index = 0; index < lines.length && rows.length < limit; index++) {
    const line = lines[index];
    const text = line.trimStart();
    if (!text) continue;
    const indent = line.length - text.length;
    while (owners.length && indent <= owners[owners.length - 1].indent) owners.pop();
    const owner = owners.at(-1);
    if (text.length > 512) continue;
    const className = /^(?:export\s+)?(?:default\s+)?(?:abstract\s+)?class\s+([\w$]{1,64})\b/.exec(text)?.[1];
    if (className) {
      owners.push({ name: className, indent });
      continue;
    }
    // A typing overload is a signature stub. Prefer the implementation below it.
    if (ext === ".py" && index && /^\s*@(?:[\w.]+\.)?overload\s*$/.test(lines[index - 1])) continue;
    const wrapper = exported.size && !indent
      ? /^(?:var|let|const)\s+([\w$]+)\s*=\s*[\w$.]+\s*\(/.exec(text)?.[1] : undefined;
    const name = wrapper && exported.has(wrapper) ? wrapper : declaration(text, ext, !!owner);
    if (!name || name.length > 80 || /^(if|while|for|switch|catch)$/.test(name)) continue;
    const symbol = owner ? `${owner.name}.${name}` : name;
    const fields = [`- \`${file}:${index + 1}\``, `\`${symbol}\``, ...references(lines, index, indent, symbol)];
    const topics = raw ? [...queryTerms(documentationSummary(raw, index, ext))].filter(term => aliases.has(term)).slice(0, 12) : [];
    if (topics.length) fields.push("topics: " + topics.join(" "));
    rows.push(fields.join(" · "));
  }
}

interface LocationMatch {
  page: WikiPage;
  declaration: string;
  name: string;
  qualified: string;
  file: string;
  references: Array<{ fragment: string; name: string; line: number; matches: string[]; weight: number }>;
  score: number;
  exact: boolean;
  primaryMatches: string[];
  corroborated: boolean;
  evidence: string[];
}

function sourcePriority(file: string): number {
  return 2 * Number(/(?:^|\/)(?:src|sources?)\//i.test(file)) + Number(/\.tsx?$/i.test(file))
    - Number(/(?:^|\/)cdn(?:\.min)?\.js$|\.cjs$/i.test(file));
}

// A broad type, property or CRUD verb cannot identify an operation by itself.
const generic = new Set([
  "get", "set", "create", "add", "delete", "update", "read", "write", "check", "search", "value", "key",
  "input", "output", "item", "string", "text", "number", "list", "default", "file", "name", "fail", "data",
  "time", "date", "format", "length", "size", "index", "start", "end", "type", "convert", "first", "last",
  "object", "path", "user", "connect", "preserve", "order", "previous",
]);

// Require separate support for the requested action when the other match only
// describes a failure, a common verb or a boundary shared by unrelated tasks.
const weakContext = new Set(["fail", "start", "end", "update", "check", "get", "create", "read", "write", "add"]);

export function isOverviewTask(task: string): boolean {
  // A request to locate the diagram builder is a source query.
  if (/架构图|\barchitecture diagram\b/i.test(task) &&
      /哪里|在哪|生成|绘制|\b(?:where|generate[ds]?|draw|build)\b/i.test(task)) return false;
  return /入门|上手|快速开始|启动命令|安装命令|安装和启动|主要入口|项目架构|架构总览|\b(?:architecture|getting started|quick\s*start|onboarding|startup commands?)\b/i.test(task);
}

const vocabulary = new WeakMap<WikiPage, { body: string; words: Map<string, string[]> }>();

// Use the same literal identifier rules for scoring and protecting a
// named declaration when a brief also has history candidates.
export function sourceIdentifiers(task: string) {
  const raw = withoutMediaTypes(task.slice(0, 512));
  const text = raw.toLowerCase();
  const identifiers = new Set(text.match(/[\w$]+/g));
  const spelled = new Set(raw.match(/[\w$]+/g));
  const explicit = new Set([...raw.matchAll(/[`'"]([\w$]+)[`'"]|\b([\w$]+)\s*\(/g)].map(m => m[1] ?? m[2]));
  const compounds = new Set<string>();
  const query = queryTerms(raw, compounds);
  const multiTerm = query.size > 1;
  function matchesSymbol(name: string) {
    const lower = name.toLowerCase();
    // A common word in a question (e.g. "tokens saved") is not a
    // request for a function called tokens. Keep explicit code references.
    if (multiTerm && spelled.has(name) && /^[a-z]+$/.test(name) && !explicit.has(name) &&
        !text.includes("." + lower) && terms(name).some(word => aliases.has(word))) return false;
    return (spelled.has(name) || (identifiers.has(lower) && /[_$]|[a-z][A-Z]/.test(name))) &&
      !stopWords.has(lower) && lower.length > 1;
  }
  return { text, identifiers, spelled, matchesSymbol, query, compounds };
}

export function matchSourceLocations(pages: WikiPage[], task: string, brief = false): WikiPage[] {
  if (!pages.length || isOverviewTask(task)) return [];
  const { text, identifiers, spelled, matchesSymbol, query, compounds } = sourceIdentifiers(task);
  if (!query.size) return [];
  const operations = operationTerms(query);
  const predicate = /是否|判断|过期|失效|能否|\b(?:whether|can|has|stale|expired)\b/i.test(text);
  // A negated operation can describe the bug, not the desired action.
  // Keep its lexical match, but require independent evidence for a bonus.
  const negated = /不应|不要|禁止|避免|\b(?:not|never|avoid|without)\b/i.test(text);
  const qualifiedNames = new Set(text.match(/[\w$]+\.[\w$]+/g));
  const hits: LocationMatch[] = [];
  const frequency = new Map<string, number>();
  const nameFrequency = new Map<string, number>();
  let declarations = 0;
  for (const page of pages) {
    // Keep tokenization local to this page revision. Identifiers and file
    // paths recur across declarations and across consecutive assistant calls.
    let cached = vocabulary.get(page);
    if (!cached || cached.body !== page.body) {
      cached = { body: page.body, words: new Map() };
      vocabulary.set(page, cached);
    }
    const words = cached.words;
    const tokens = (id: string) => {
      let parts = words.get(id);
      if (!parts) words.set(id, (parts = terms(id)));
      return parts;
    };
    for (const row of page.body.slice(0, 2_000_000).split("\n", MAX_SOURCE_LOCATIONS + 8)) {
      if (!row.startsWith("- `") || row.length > 1024) continue;
      const [location, symbol, ...fragments] = row.split(" · ");
      const file = /^- `([^`]+):\d+`$/.exec(location)?.[1];
      const qualified = /^`([\w$#.]+)`$/.exec(symbol)?.[1];
      if (!file || !qualified || !isLocationSource(file)) continue;
      const names = qualified.split(".");
      const name = names.pop()!;
      const primary = tokens(name);
      const owner = tokens(names.join("."));
      const path = tokens(file.replace(/\.\w+$/, ""));
      const topics = fragments.find(f => f.startsWith("topics: "))?.slice(8).split(" ", 12)
        .filter(term => aliases.has(term) && query.has(term)) ?? [];
      const refs = fragments.slice(0, MAX_REFERENCES).flatMap((fragment) => {
        const match = /^L(\d+) `([\w$.]+)`( =)?$/.exec(fragment);
        if (!match) return [];
        const identifier = match[2];
        const matches = tokens(identifier).filter((word) => query.has(word));
        const novel = matches.filter((word) => !primary.includes(word) && !owner.includes(word));
        const weight = novel.length * 4 + matches.length + Number(identifier.includes(".")) - Number(/(?:Error|Exception)$/.test(identifier));
        const computed = !!match[3] && matches.length >= 2 && matches.length === tokens(identifier).length &&
          (query.has("compute") || query.has("estimate"));
        return [{ fragment: fragment.replace(/ =$/, ""), name: identifier.split(".").pop()!,
          line: Number(match[1]), matches, computed, weight: weight + (computed ? 10 : 0) }];
      });
      const nearby = new Set(refs.flatMap((ref) => ref.matches));
      const lower = name.toLowerCase();
      const exact = matchesSymbol(name);
      const evidence = [...new Set([...primary, ...owner, ...nearby, ...topics])].filter((word) => query.has(word));
      const primaryMatches = primary.filter(word => query.has(word));
      for (const word of primaryMatches) nameFrequency.set(word, (nameFrequency.get(word) ?? 0) + 1);
      declarations++;
      for (const word of evidence) frequency.set(word, (frequency.get(word) ?? 0) + 1);
      let score = exact ? (generic.has(lower) ? 10 : 25) : 0;
      if (exact && spelled.has(name) && /[_$]|[a-z][A-Z]/.test(name)) score += 20;
      if (qualifiedNames.has(qualified.toLowerCase())) score += 18;
      if (refs.some((ref) => ref.name.includes("_") && identifiers.has(ref.name.toLowerCase()))) score += 8;
      if (nearby.size > 1 && refs.some((ref) => new Set(ref.matches).size > 1)) score += 3;
      for (const word of query) {
        if (primary.includes(word)) score += 10;
        else if (owner.includes(word)) score += 5;
        else if (topics.includes(word)) score += 4;
        else if (nearby.has(word)) score += 3;
        else if (path.includes(word)) score += 2;
      }
      if (score < 5) continue;
      // Prefer independent corroborating evidence over a coincidental identifier.
      if (evidence.length >= 3) score += 2;
      // Reward a whole action and subject (parseDate) over a partial
      // match in a more specialized name (parseDatePattern).
      const complete = primary.every(word => stopWords.has(word) || query.has(word) ||
        primaryMatches.some(left => primaryMatches.some(right => word === left + right)));
      if (!predicate && complete && primaryMatches.length >= 2) score += 8;
      // The object being converted is weak evidence compared with the
      // requested operation and representation (file, string, bytes).
      if (!exact && evidence.includes("object") && operations.size) score -= 5;
      const focus = primaryMatches.filter(word => operations.has(word));
      if (focus.length) {
        score += 9 * focus.length;
        if (complete) score += 4;
        if (primary.length === 1) score += 5;
      }
      // A requested projection (sort by key, group by property) is often
      // encoded by a standalone suffix in both snake_case and camelCase.
      if (primary.at(-1) === "by" && primaryMatches.length &&
          (query.has("key") || query.has("property") || query.has("category"))) score += 16;
      // A method whose entire name expresses the operation is stronger
      // than helper functions which just mention it in their documentation.
      if (primaryMatches.length && complete && owner.some(word => query.has(word) && !primary.includes(word)) &&
          primaryMatches.some(word => !generic.has(word))) score += 6;
      // A complete multi-term value defined here is as informative as the
      // same words in a function name when asking how it is calculated.
      if (refs.some(ref => ref.computed)) score += 24;
      // A predicate and its subject can span the function name and parameters.
      // Prefer a concrete state check over a generic action on the same subject.
      if (predicate &&
          /^(?:is|has|can)(?:_|[A-Z])/.test(name) && primaryMatches.some(word => !generic.has(word))
          && evidence.some(word => (complete || !generic.has(word)) && !primary.includes(word))) {
        score += query.has("check") ? 18 : 10;
      }
      if (primaryMatches.some(word => topics.includes(word))) score += 2;
      // Constructor names often encode the source type without a separator.
      // A bare type name should not outweigh both the type and the action.
      if (query.has("create") && /^from_?\w/.test(lower) && primaryMatches.length) score += 10;
      const corroborated = primaryMatches.some(word => !generic.has(word) && topics.includes(word));
      if ((exact || query.size === 1 || corroborated) && lower.length > 3 && query.has(lower) && !generic.has(lower) && (!negated || corroborated)) score += 6;
      score -= Math.min(2, primary.filter((word) => !query.has(word)).length * 0.5);
      hits.push({ page, name, qualified, file, score, exact, primaryMatches, corroborated, evidence, declaration: `${location} · ${symbol}`, references: refs });
    }
  }
  // Downweight terms shared by most declarations. A rare local identifier helps
  // distinguish functions with the same name without persisting source text.
  for (const hit of hits) {
    for (const word of hit.evidence) {
      const specificity = Math.log2((1 + declarations) / (1 + frequency.get(word)!));
      hit.score += Math.min(4, specificity) - (generic.has(word) ? 2 : 0);
      if (hit.primaryMatches.includes(word) && !generic.has(word)) {
        hit.score += Math.min(5, Math.log2((1 + declarations) / (1 + nameFrequency.get(word)!)));
      }
    }
    if (/(?:^|\/)(?:examples?|demos?|designs?|fixtures?|benchmarks?)(?:\/|$)/i.test(hit.file)) hit.score *= 0.55;
  }
  hits.sort((left, right) => right.score - left.score || sourcePriority(right.file) - sourcePriority(left.file));
  const best = hits[0];
  const wantsCode = /哪里|哪[个里]|实现|函数|方法|定位|源码|\b(?:where|which|function|method|implementation)\b/i.test(task);
  if (!best || best.score < (wantsCode ? 7 : 8)) return [];
  if (brief && (!best.exact || generic.has(best.name.toLowerCase()))) {
    if (!wantsCode && best.evidence.some(term => weakContext.has(term))) {
      const specific = best.evidence.filter(term => !weakContext.has(term));
      const missing = [...query].filter(term => aliases.has(term) && !weakContext.has(term) && !best.evidence.includes(term));
      if (specific.length < 2 && missing.length >= 2) return [];
    }
    if (best.evidence.length < 2) {
      const word = best.evidence[0];
      if (!best.primaryMatches.length || (generic.has(word) && !best.exact)) return [];
      // An inferred compound is already supported by multiple query cues.
      // A literal verb such as "retry" conveys no evidence of the domain.
      const composite = compounds.has(word);
      if ([...query].filter(term => aliases.has(term)).length >= 4 && !composite) return [];
      if (!identifiers.has(word) && !composite && (nameFrequency.get(word) !== 1 || query.size > 2) &&
          !(best.corroborated && best.score >= 15 && (nameFrequency.get(word) ?? Infinity) <= 3)) return [];
      if (generic.has(word) && query.size > 1 && nameFrequency.get(word)! > 1) return [];
    } else if (best.evidence.length === 2 && !wantsCode) {
      if (!best.primaryMatches.length && best.score < 18) return [];
      if (query.size >= 4 && best.primaryMatches.length < 2 && best.evidence.some(word => weakContext.has(word))) return [];
    }
  }
  const related = (hit: LocationMatch) => hit.page === best.page && hit.references.some((ref) => ref.name === best.name);
  const typed = new Set<string>();
  const definitive = brief && best.exact && spelled.has(best.name) && !generic.has(best.name.toLowerCase()) &&
    hits.every(hit => hit === best || !hit.exact);
  const matches = hits.filter((hit) => {
    if (definitive && hit !== best && !related(hit)) return false;
    const threshold = brief ? (hit.corroborated && !best.exact ? 0.44 : 0.55) : 0.6;
    if (hit.score < best.score * threshold && !related(hit)) return false;
    const key = `${hit.page.slug}:${hit.qualified}`;
    if (/\.tsx?$/i.test(hit.file)) typed.add(key);
    return !(/\.[cm]?jsx?$/i.test(hit.file) && typed.has(key));
  }).slice(0, brief ? 3 : 5);
  const blocks = new Map<WikiPage, string[]>();
  for (const hit of matches) {
    const refs = hit.references.filter((ref) => ref.name === best.name || ref.matches.some(m => !brief || !hit.primaryMatches.includes(m)))
      .sort((left, right) => right.weight - left.weight).slice(0, brief ? 2 : 4).sort((left, right) => left.line - right.line);
    const rows = blocks.get(hit.page) ?? [];
    rows.push([hit.declaration, ...refs.map((ref) => ref.fragment)].join(" · "));
    blocks.set(hit.page, rows);
  }
  return Array.from(blocks, ([page, rows]) => ({ ...page, summary: "", body: rows.join("\n") }));
}
