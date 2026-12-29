import type { Citation, Contradiction } from "./types.js";

export interface CompiledCandidate {
  targetSlug: string;
  title: string;
  category: string;
  tags: string[];
  summary: string;
  reason: string;
  action: "create" | "update";
  newContent: string;
  contradictions: Contradiction[];
  citations: Citation[];
  sources: string[];
}

export interface CompileReport {
  /** A model was configured but could not produce the page, so the local compiler stood in. */
  degraded?: (reason: string) => void;
}

export function disambiguateSlug(base: string, used: Set<string>): string {
  let slug = base;
  if (used.has(slug)) {
    let idx = 2;
    while (used.has(`${base}-${idx}`)) idx++;
    slug = `${base}-${idx}`;
  }
  used.add(slug);
  return slug;
}

export function sanitizePipe(s: string): string {
  return s.replace(/\r?\n/g, " ").replace(/\|/g, "/").trim();
}
