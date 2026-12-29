export function extractQuickStartFromReadme(readme: string): string {
  const lines = readme.split(/\r?\n/);
  const headingRe =
    /^(#{1,3})\s+.*?(?:quick\s*start|getting\s*started|install|usage|running|how\s+to\s+run|快速开始|启动|安装)/i;
  const anyHeadingRe = /^(#{1,3})\s+/;
  const sections: string[] = [];

  let inFence = false;
  let capturingLevel = 0;
  let buffer: string[] = [];

  const flush = () => {
    const text = buffer.join("\n").trim();
    if (text) sections.push(text);
    buffer = [];
    capturingLevel = 0;
  };

  for (const line of lines) {
    const trimmed = line.trim();
    if (/^(?:```|~~~)/.test(trimmed)) {
      inFence = !inFence;
      if (capturingLevel > 0) buffer.push(line);
      continue;
    }

    if (!inFence) {
      const hMatch = line.match(anyHeadingRe);
      if (hMatch) {
        const level = hMatch[1].length;
        if (capturingLevel > 0 && level <= capturingLevel) {
          flush();
          if (sections.length >= 2) break;
        }
        if (capturingLevel === 0 && headingRe.test(line)) {
          capturingLevel = level;
          buffer.push(line);
          continue;
        }
      }
    }

    if (capturingLevel > 0) {
      buffer.push(line);
    }
  }
  if (capturingLevel > 0 && sections.length < 2) flush();

  if (sections.length > 0) {
    return sections.join("\n\n").slice(0, 2800).trim();
  }

  // Fallback: capture first 2 fenced shell/bash code blocks (CRLF-safe)
  const codeBlocks = Array.from(readme.matchAll(/```(?:bash|sh|zsh|shell|console)?\r?\n([\s\S]*?)```/gi))
    .slice(0, 2)
    .map((m) => "```bash\n" + m[1].trim() + "\n```");
  return codeBlocks.join("\n\n").slice(0, 1800);
}

/**
 * Extracts a clean, human-readable project overview from README.md (stripping HTML banners,
 * badge bars, and nav link rows) so "What is <project>?" queries get grounded answers.
 */
export function extractOverviewFromReadme(readme: string): string {
  // Strip HTML comments and centered badge/banner blocks before parsing prose
  const stripped = readme
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<(?:p|div|picture|figure)\b[^>]*>[\s\S]*?<\/(?:p|div|picture|figure)>/gi, "")
    .replace(/<(?:img|br|hr|source)\b[^>]*\/?>/gi, "");

  const lines = stripped.split(/\r?\n/);
  const introParagraphs: string[] = [];
  let tagline = "";
  let inFence = false;
  let currentPara: string[] = [];

  const flushPara = () => {
    const joined = currentPara.join(" ").replace(/\s+/g, " ").trim();
    currentPara = [];
    if (!joined || joined.length < 24) return;
    // Skip badge-only or link-bar lines like "[Website](...) · [Docs](...)"
    if (/^(\[!?\[[^\]]*\]\([^)]*\)\]\([^)]*\)\s*)+$/.test(joined)) return;
    if (/^(?:\[[^\]]+\]\([^)]+\)\s*[·|•\-]\s*){2,}/.test(joined)) return;
    introParagraphs.push(joined);
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (/^(`{3,}|~{3,})/.test(trimmed)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    if (/^#\s+/.test(trimmed) && !tagline) {
      tagline = trimmed.replace(/^#\s+/, "").trim();
      continue;
    }
    if (/^##\s+/.test(trimmed)) {
      flushPara();
      if (introParagraphs.length > 0) break;
      // If no intro before the first H2, check if this H2 is itself an Overview/About/Intro section
      if (!/^##\s+.*(overview|about|intro|what is|why |features|简介|概述|是什么|特性)/i.test(trimmed)) {
        break;
      }
      continue;
    }
    if (!trimmed) {
      flushPara();
      if (introParagraphs.length >= 2) break;
      continue;
    }
    if (trimmed.startsWith("<") && trimmed.endsWith(">")) continue;
    currentPara.push(trimmed);
  }
  flushPara();

  if (introParagraphs.length === 0) {
    return tagline.slice(0, 300);
  }
  const combined = introParagraphs.slice(0, 2).join("\n\n").trim();
  if (combined.length <= 1500) return combined;
  const cut = combined.slice(0, 1500);
  const lastStop = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("。"), cut.lastIndexOf("\n"));
  return (lastStop > 400 ? cut.slice(0, lastStop + 1) : cut).trim();
}
