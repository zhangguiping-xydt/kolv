import { redactSecrets } from "./memory-distiller.js";

// Explicit facts only. Values are deliberately case-sensitive and aren't
// inferred from words in a question, e.g. "not for retail customers".
export type LessonConditions = Record<string, string>;

export function parseConditions(value: unknown): LessonConditions | undefined {
  if (value === undefined) return;
  const invalid = () => new Error("Expected 1–8 short, non-sensitive string conditions");
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    ![null, Object.prototype].includes(Object.getPrototypeOf(value))
  )
    throw invalid();
  const entries = Object.entries(value);
  if (!entries.length || entries.length > 8) throw invalid();
  for (const [key, text] of entries) {
    if (
      !/^[\p{L}][\p{L}\p{N}_.-]{0,39}$/u.test(key) ||
      /^(?:constructor|prototype)$/i.test(key) ||
      typeof text !== "string" ||
      !text ||
      text.length > 240 ||
      text.trim() !== text ||
      /[\x00-\x1f\x7f<>]|\[\[|\]\]/.test(text) ||
      /(?:secret|password|token|credential|api[-_ ]?key|密码|密钥)/i.test(key) ||
      redactSecrets(key + "=" + text) !== key + "=" + text
    )
      throw invalid();
  }
  return Object.fromEntries(entries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
}

// Discard the argument text when finding a subject. It may contain another
// lesson's name or something that looks like a key=value condition.
function extractCall(task: string) {
  const start = /(?<![\w.$])[a-zA-Z_$][\w.$]*\s*\(/.exec(task);
  if (!start) return { subject: task };
  let depth = 0,
    quote = "";
  const left = start.index + start[0].length - 1;
  for (let i = left; i < task.length; i++) {
    const c = task[i];
    if (quote) {
      if (c === "\\") i++;
      else if (c === quote) quote = "";
    } else if (c === '"' || c === "'" || c === "`") quote = c;
    else if (c === "(") depth++;
    else if (c === ")" && --depth === 0) {
      const tail = task.slice(i + 1);
      if (/(?<![\w.$])[a-zA-Z_$][\w.$]*\s*\(/.test(tail)) return { subject: task, invalid: true };
      return { subject: task.slice(0, left) + " " + tail, call: task.slice(start.index, i + 1) };
    }
  }
  return { subject: task.slice(0, left), invalid: true };
}

// Recognize only a complete suffix on a named subject, or a separate
// "when:" line. Never fill a missing fact from a candidate lesson.
export function lessonQuery(task: string, when?: LessonConditions) {
  const supplied = parseConditions(when);
  const { subject: raw, call, invalid } = extractCall(task);
  const marker = /\r?\n(?:when|条件)[:：][ \t]*/i.exec(raw);
  const suffix = marker ?? /\s(?=[\p{L}][\p{L}\p{N}_.-]{0,39}=)/u.exec(raw);
  const subject = (suffix ? raw.slice(0, suffix.index) : raw).trim();
  const withheld = { subject: raw.replace(/=[^\s，。!?]+/gu, " "), actual: null, requireExact: false };
  if (invalid || subject.includes("=") || (call && supplied?.call && supplied.call !== call)) return withheld;
  if (
    (call || suffix || supplied) &&
    /(?:\b(?:not|never|except|or|unless|exclude|instead|without|neither|nor)\b|并非|不是|不要|不含|排除|或|还是|除外|非适用|并不|勿用|无需|不适用|未使用|[!|])/i.test(
      subject,
    )
  )
    return withheld;
  const facts: LessonConditions = { ...supplied, ...(call ? { call } : {}) };
  if (!suffix) return { subject, actual: call ? facts : supplied };
  const seen = new Set<string>();
  const fields = raw
    .slice(suffix.index + suffix[0].length)
    .trim()
    .split(/[ \t]+/);
  for (const field of fields) {
    const match = /^([\p{L}][\p{L}\p{N}_.-]*)=([\p{L}\p{N}_-]+(?:\.[\p{L}\p{N}_-]+)*)$/u.exec(field);
    if (!match) return withheld;
    const [, key, value] = match;
    if (key === "call" || seen.has(key) || (Object.hasOwn(facts, key) && facts[key] !== value))
      return withheld;
    seen.add(key);
    facts[key] = value;
  }
  try {
    return { subject, actual: parseConditions(facts), requireExact: !marker };
  } catch {
    return withheld;
  }
}

// This also scopes older records exported by the single-call replay harness.
export function lessonConditions(solution: string, when?: LessonConditions) {
  const call = /^([a-zA-Z_$][\w.$]*\s*\(.*\))\s+(?:returns?\b|=>|返回)/.exec(solution)?.[1];
  if (!call) return parseConditions(when);
  if (when?.call !== undefined && when.call !== call)
    throw new Error("The supplied call differs from the verified result");
  return parseConditions({ ...parseConditions(when), call });
}

export function sameConditions(expected?: LessonConditions, actual?: LessonConditions | null) {
  if (!expected || !actual) return expected === actual;
  return (
    Object.keys(expected).length === Object.keys(actual).length &&
    Object.entries(expected).every(([key, value]) => Object.hasOwn(actual, key) && actual[key] === value)
  );
}
