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

// Literal calls are compared as text. Never evaluate arguments or normalize
// the contents of quoted strings. Multiple or incomplete calls fail closed.
export function queryConditions(task: string, when?: LessonConditions) {
  const facts = parseConditions(when);
  const start = /[a-zA-Z_$][\w.$]*\s*\(/.exec(task);
  if (!start) return facts;
  let depth = 0,
    quote = "";
  for (let i = start.index + start[0].length - 1; i < task.length; i++) {
    const c = task[i];
    if (quote) {
      if (c === "\\") i++;
      else if (c === quote) quote = "";
    } else if (c === '"' || c === "'" || c === "`") quote = c;
    else if (c === "(") depth++;
    else if (c === ")" && --depth === 0) {
      const call = task.slice(start.index, i + 1);
      if (/[a-zA-Z_$][\w.$]*\s*\(/.test(task.slice(i + 1)) || (facts?.call && facts.call !== call))
        return null;
      return { ...facts, call };
    }
  }
  return null;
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
