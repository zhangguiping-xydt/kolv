import type { AskResult, Citation, KolvConfig, LLMProvider, WikiPage } from "./types.js";
import { tokenizeMixed } from "./embeddings.js";
import { callLLM, formatFriendlyLlmError, resolveProviderSettings, safeTruncate, type LLMRuntimeOptions } from "./llm-client.js";

const QA_STOPWORDS = new Set([
  "the", "and", "for", "with", "that", "this", "from", "how", "what", "why", "when", "where",
  "are", "was", "were", "can", "does", "do", "is", "to", "in", "of", "on", "at", "by", "an",
  "怎么", "如何", "什么", "为什么", "是否", "可以", "请问",
]);

const QA_INTENT_EXPANSIONS: Array<{ pattern: RegExp; extra: string[] }> = [
  {
    pattern: /(启动|运行|安装|部署|开启|怎么用|上手|快速开始|start|startup|install|quickstart|onboard|launch|setup|run)/i,
    extra: ["start", "startup", "install", "quick start", "onboard", "dev", "run", "gateway", "serve", "cli"],
  },
  {
    pattern: /(架构|模块|依赖|拓扑|结构|architecture|module|dependency|topology|design)/i,
    extra: ["architecture", "module", "dependency", "core", "layer"],
  },
  {
    pattern: /(是什么|干什么|做什么|介绍|简介|用途|概述|what is|about|overview|summary|explain)/i,
    extra: ["overview", "项目简介", "open-source", "assistant", "platform", "compiler", "framework", "architecture"],
  },
  {
    pattern: /(配置|环境|密钥|config|env|setting|key|token)/i,
    extra: ["config", "env", "api", "port", "setting"],
  },
];

function extractQueryMatchTerms(question: string): string[] {
  const terms = new Set<string>();
  for (const tok of tokenizeMixed(question)) {
    if (QA_STOPWORDS.has(tok)) continue;
    terms.add(tok);
    if (/[\u4e00-\u9fff]{2,}/.test(tok)) {
      for (let i = 0; i < tok.length - 1; i++) {
        const bi = tok.slice(i, i + 2);
        if (!QA_STOPWORDS.has(bi)) terms.add(bi);
      }
    }
  }
  for (const exp of QA_INTENT_EXPANSIONS) {
    if (exp.pattern.test(question)) {
      for (const word of exp.extra) terms.add(word);
    }
  }
  return Array.from(terms);
}

/**
 * Compacts Mermaid boilerplate and prioritizes query-relevant Markdown sections so
 * critical sections (e.g. Core Modules, Quick Start scripts) are never truncated away.
 */
function buildGroundedPageContext(page: WikiPage, queryTerms: string[], maxChars = 3600): string {
  // Replace bulky mermaid blocks with a 1-line placeholder to preserve token budget for prose & commands
  const compacted = page.body.replace(/```mermaid[\s\S]*?```/gi, "[Mermaid diagram omitted for brevity]");
  if (compacted.length <= maxChars) return compacted;

  const sections = compacted.split(/(?=^##\s+)/m);
  if (sections.length <= 1) return safeTruncate(compacted, maxChars);

  const scored = sections.map((sec, idx) => {
    const lower = sec.toLowerCase();
    let hits = idx === 0 ? 1 : 0; // slight preference for intro
    for (const term of queryTerms) {
      if (lower.includes(term)) hits += 2;
    }
    return { sec, idx, hits };
  });

  scored.sort((a, b) => b.hits - a.hits || a.idx - b.idx);
  const chosen: Array<{ sec: string; idx: number }> = [];
  let used = 0;
  for (const item of scored) {
    if (used + item.sec.length <= maxChars || chosen.length === 0) {
      chosen.push({ sec: item.sec, idx: item.idx });
      used += item.sec.length;
    }
    if (used >= maxChars) break;
  }
  chosen.sort((a, b) => a.idx - b.idx);
  return safeTruncate(chosen.map((c) => c.sec.trim()).join("\n\n"), maxChars);
}

function collectDeduplicatedCitations(pages: WikiPage[], answerText?: string, limit = 6): Citation[] {
  const orderedPages = answerText
    ? [...pages].sort((a, b) => {
        const aRef = answerText.includes(`[[${a.slug}`) ? 1 : 0;
        const bRef = answerText.includes(`[[${b.slug}`) ? 1 : 0;
        return bRef - aRef;
      })
    : pages;

  const seen = new Set<string>();
  const out: Citation[] = [];
  for (const p of orderedPages) {
    const list =
      p.citations.length > 0
        ? p.citations.slice(0, 2)
        : [{ id: p.slug, source: p.title, location: `wiki/${p.slug}.md`, excerpt: p.summary }];
    for (const c of list) {
      const key = `${c.source}\0${c.location}\0${c.excerpt}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ ...c, id: String(out.length + 1) });
      if (out.length >= limit) return out;
    }
  }
  return out;
}

const GREETING_OR_HELP_RE =
  /^(?:hi+|hello+|hey+|yo+|hola|morning|good\s+(?:morning|afternoon|evening)|help|who\s+are\s+you|what\s+can\s+you\s+do|你好|您好|嗨|哈喽|早安|晚上好|在吗|你是谁|你能做什么|你能干嘛|怎么用|介绍一下|有什么内容|帮我看看)[!?！？。.,\s]*$/i;

export async function answerQuestionFromPages(
  question: string,
  pages: WikiPage[],
  config: KolvConfig,
  runtime?: LLMRuntimeOptions,
  meta?: { matchModes?: Map<string, string>; embeddingModel?: string; allVaultPages?: WikiPage[] }
): Promise<AskResult> {
  const isZh = runtime?.language === "zh" || (!runtime?.language && /[\u4e00-\u9fff]/.test(question));
  const vaultPages = meta?.allVaultPages && meta.allVaultPages.length > 0 ? meta.allVaultPages : pages;
  const isGreeting = GREETING_OR_HELP_RE.test(question.trim());

  // Handle greetings / casual small-talk warmly instead of returning an empty-search error
  if (isGreeting) {
    const overviewPages = vaultPages.slice(0, 5);
    const resolved = resolveProviderSettings(config, runtime);
    if (resolved.provider !== "local-heuristic") {
      try {
        const toc = overviewPages.map((p) => `- [[${p.slug}|${p.title}]]: ${p.summary}`).join("\n");
        const reply = await callLLM(
          config,
          isZh
            ? "你是 Kolv 本地 AI 记忆助手。请自然、简短地用简体中文回应用户的问候，并结合当前知识库已有的核心内容，友好地提示他可以怎么开始提问或操作（保留 [[slug|标题]] 链接）。"
            : "You are Kolv, a friendly local-first AI memory assistant. Respond naturally and concisely to the user's greeting and briefly highlight what is in their current vault using [[slug|title]] links.",
          `User said: "${question}"\nVault: ${config.vaultName} (${vaultPages.length} pages)\nTop memories:\n${toc || "(empty)"}`,
          runtime
        );
        if (reply?.trim()) {
          return {
            answer: reply.trim(),
            citations: [],
            referencedPages: overviewPages.map((p) => ({
              slug: p.slug,
              title: p.title,
              category: p.category,
            })),
            providerUsed: resolved.provider,
            embeddingModel: meta?.embeddingModel,
          };
        }
      } catch {
        // fall through to warm local greeting
      }
    }

    const tocLines = overviewPages.map((p) => `- **[[${p.slug}|${p.title}]]**${p.summary ? ` — ${p.summary}` : ""}`);
    const greetingBody =
      vaultPages.length > 0
        ? isZh
          ? [
              `你好！我是 **Kolv**，你的本地 AI 记忆助手。`,
              "",
              `当前 **「${config.vaultName}」** 已经记住 **${vaultPages.length} 篇**内容，包括：`,
              "",
              ...tocLines,
              "",
              `你可以直接问我其中任何模块或概念、把文件/网页链接直接丢进输入框让我记住，或者去左侧 **「连接 AI」** 一键同步给 Claude Code / Cursor。`,
            ].join("\n")
          : [
              `Hi! I'm **Kolv**, your local AI memory assistant.`,
              "",
              `**${config.vaultName}** currently holds **${vaultPages.length} memories**, including:`,
              "",
              ...tocLines,
              "",
              `Ask me anything about these topics, drop a file or paste a URL to learn new material, or head to **Connect AI** to sync with Claude Code / Cursor.`,
            ].join("\n")
        : isZh
          ? `你好！我是 **Kolv**，你的本地 AI 记忆助手。当前记忆库还是空的——点左下角 **「+ 添加项目或资料」**，或直接把文件拖进来、粘贴网页链接，我就能帮你整理并记住它们。`
          : `Hi! I'm **Kolv**, your local AI memory assistant. This vault is empty right now — click **+ Add Folder or Repo**, drop a file, or paste a URL to get started.`;

    return {
      answer: greetingBody,
      citations: [],
      referencedPages: overviewPages.map((p) => ({
        slug: p.slug,
        title: p.title,
        category: p.category,
      })),
      providerUsed: "local-heuristic",
      embeddingModel: meta?.embeddingModel,
    };
  }

  if (pages.length === 0) {
    // Truly empty vault
    if (vaultPages.length === 0) {
      return {
        answer: isZh
          ? "当前记忆库还没有内容——你可以点击左下角 **「+ 添加项目或资料」**，或者直接把 PDF/文档拖进来、粘贴网页链接。"
          : "This memory vault is empty yet — click **+ Add Folder or Repo**, drag in a file, or paste a URL to learn it.",
        citations: [],
        referencedPages: [],
        providerUsed: "local-heuristic",
        embeddingModel: meta?.embeddingModel,
      };
    }

    // Vault HAS pages, but no exact lexical/vector hit: if LLM is configured, still answer naturally using vault overview
    const fallbackPages = vaultPages.slice(0, 4);
    const resolved = resolveProviderSettings(config, runtime);
    if (resolved.provider !== "local-heuristic") {
      try {
        const overviewCtx = fallbackPages
          .map((p, i) => `[Page ${i + 1}: ${p.title} ([[${p.slug}]])]\n${p.summary}\n${p.body.slice(0, 1200)}`)
          .join("\n\n---\n\n");
        const reply = await callLLM(
          config,
          isZh
            ? "你是 Kolv 本地 AI 记忆助手。用户的提问没有精确命中某个特定词条，请基于下面提供的知识库概览自然地回答；如果库里确实没有对应信息，请坦诚说明并引导用户换个关键词或导入相关资料。"
            : "You are Kolv, a local AI memory assistant. The user's query had no exact search hit; answer helpfully using the vault overview below, and be transparent if the topic isn't covered yet.",
          `Question: ${question}\n\nVault Overview:\n${overviewCtx}`,
          runtime
        );
        if (reply?.trim()) {
          return {
            answer: reply.trim(),
            citations: [],
            referencedPages: fallbackPages.map((p) => ({
              slug: p.slug,
              title: p.title,
              category: p.category,
            })),
            providerUsed: resolved.provider,
            embeddingModel: meta?.embeddingModel,
          };
        }
      } catch {
        // fall through to helpful local guidance
      }
    }

    const listLines = vaultPages
      .slice(0, 6)
      .map((p) => `- **[[${p.slug}|${p.title}]]**${p.summary ? ` — ${p.summary}` : ""}`);
    return {
      answer: isZh
        ? [
            `我在 **「${config.vaultName}」** 现有的 ${vaultPages.length} 篇记忆中，没有直接匹配到与「${question}」相关的词条。`,
            "",
            `当前库里主要包含以下主题（点击可直接查看，或用其中关键词提问）：`,
            "",
            ...listLines,
            "",
            `> *提示：目前使用的是零配置本地检索模式；在右上角「设置」中填入大模型 API 或本地 Ollama 后，即可支持自由自然语言对话。*`,
          ].join("\n")
        : [
            `I didn't find an exact match for "${question}" across the ${vaultPages.length} memories in **${config.vaultName}**.`,
            "",
            `Here is what's currently in this vault (click any entry to read, or ask using related keywords):`,
            "",
            ...listLines,
            "",
            `> *Tip: You're in zero-config local search mode. Add an LLM API key or local Ollama in Settings for full conversational answers.*`,
          ].join("\n"),
      citations: [],
      referencedPages: [],
      providerUsed: "local-heuristic",
      embeddingModel: meta?.embeddingModel,
    };
  }

  const queryTerms = extractQueryMatchTerms(question);
  const contextText = pages
    .map((p, idx) => `[Page ${idx + 1}: ${p.title} ([[${p.slug}]])]\n${buildGroundedPageContext(p, queryTerms, 3600)}`)
    .join("\n\n---\n\n");

  const systemPrompt = [
    "You are Kolv's grounded knowledge assistant.",
    "Answer strictly using the compiled wiki pages provided below.",
    "Cite sources inline using [[slug]] and bullet key takeaways clearly.",
    "If there is uncertainty or a known contradiction in the vault, call it out explicitly.",
    ...(isZh ? ["Reply in Simplified Chinese (简体中文), keeping code symbols, commands, file paths, and [[slug]] links intact."] : []),
  ].join("\n");

  const refPages = pages.map((p) => ({
    slug: p.slug,
    title: p.title,
    category: p.category,
    matchMode: meta?.matchModes?.get(p.slug) ?? "graph",
  }));

  let llmWarning: string | undefined;
  let resolvedProvider: LLMProvider = runtime?.provider ?? config.provider;
  let apiKeyForScrub: string | undefined;
  try {
    const resolved = resolveProviderSettings(config, runtime);
    resolvedProvider = resolved.provider;
    apiKeyForScrub = resolved.apiKey;
    const llmAnswer = await callLLM(
      config,
      systemPrompt,
      `Question: ${question}\n\nCompiled Wiki Context:\n${contextText}`,
      runtime
    );
    if (llmAnswer) {
      return {
        answer: llmAnswer,
        citations: collectDeduplicatedCitations(pages, llmAnswer, 6),
        referencedPages: refPages,
        providerUsed: resolvedProvider,
        embeddingModel: meta?.embeddingModel,
      };
    }
    if (resolvedProvider !== "local-heuristic") {
      llmWarning = isZh
        ? `${resolvedProvider} 返回了空内容，已自动回退为本地词条检索回答。`
        : `LLM (${resolvedProvider}) returned an empty response — showing local grounded synthesis.`;
    }
  } catch (err) {
    const friendly = formatFriendlyLlmError(
      resolvedProvider,
      err instanceof Error ? err.message : String(err),
      isZh,
      apiKeyForScrub
    );
    llmWarning = isZh
      ? `${friendly}（当前已自动展示本地检索结果）`
      : `${friendly} — showing local grounded synthesis.`;
  }

  const wantsCommands = /(启动|运行|安装|部署|开启|怎么用|命令|start|startup|install|quickstart|onboard|launch|run|cli)/i.test(question);
  const wantsOverview = /(是什么|干什么|做什么|介绍|简介|用途|概述|what is|about|overview)/i.test(question);
  const highlights: string[] = [];
  for (let pIdx = 0; pIdx < Math.min(pages.length, 4); pIdx++) {
    const page = pages[pIdx];
    const noMermaid = page.body.replace(/```mermaid[\s\S]*?```/gi, "");
    const rawLines = noMermaid.split(/\r?\n/);
    const candidates: Array<{ text: string; heading: string; isCommand: boolean; isShell: boolean; order: number }> = [];
    let currentHeading = "";
    let inShellFence = false;
    let inOtherFence = false;

    for (let li = 0; li < rawLines.length; li++) {
      const trimmed = rawLines[li].trim();
      if (/^```(?:bash|sh|zsh|shell|console|powershell)/i.test(trimmed)) {
        inShellFence = true;
        continue;
      }
      if (/^```/.test(trimmed)) {
        if (inShellFence) inShellFence = false;
        else inOtherFence = !inOtherFence;
        continue;
      }
      if (inOtherFence || !trimmed) continue;
      if (inShellFence) {
        if (!trimmed.startsWith("#") && trimmed.length >= 6) {
          candidates.push({ text: `\`${trimmed}\``, heading: currentHeading, isCommand: true, isShell: true, order: li });
        }
        continue;
      }
      if (/^#{1,4}\s+/.test(trimmed)) {
        currentHeading = trimmed.replace(/^#{1,4}\s+/, "").trim();
        continue;
      }
      if (trimmed.startsWith("- [^") || trimmed.startsWith("<!--") || trimmed.length < 12) {
        continue;
      }
      const isScriptBullet = /^[-*]\s+`[^`]+`\s*:\s*`[^`]+`/.test(trimmed);
      candidates.push({ text: trimmed, heading: currentHeading, isCommand: isScriptBullet, isShell: false, order: li });
    }

    const scored = candidates.map((c) => {
      const lower = c.text.toLowerCase();
      const headLower = c.heading.toLowerCase();
      let textHits = 0;
      let headHits = 0;
      for (const term of queryTerms) {
        if (lower.includes(term)) textHits += 2;
        if (headLower.includes(term)) headHits += 1.5;
      }
      let score = textHits + Math.min(3, headHits);
      if (wantsCommands && c.isCommand) score += c.isShell ? 4.5 : 3;
      if (wantsCommands && /(quick\s*start|install|startup|安装|启动)/i.test(c.heading)) score += 2.5;
      if (wantsOverview && /(overview|项目简介|about|intro)/i.test(c.heading)) score += 6;
      return { ...c, score };
    });

    scored.sort((a, b) => b.score - a.score || a.order - b.order);

    const hasHighValueCommands = wantsCommands && scored.some((s) => s.isCommand && s.score >= 5);
    const maxSnippets =
      wantsCommands && (pIdx === 0 || hasHighValueCommands)
        ? 4
        : pIdx === 0
          ? 2
          : 1;
    const picked: typeof scored = [];
    const seenText = new Set<string>();
    for (const item of scored) {
      if (picked.length >= maxSnippets) break;
      if (picked.length > 0 && item.score <= 0) break;
      const clean = item.text.replace(/^[-*]\s+/, "");
      if (seenText.has(clean)) continue;
      seenText.add(clean);
      picked.push(item);
    }

    const cleanSnippet = (raw: string) =>
      raw
        .replace(/^[-*]\s+/, "")
        .replace(/\s*\[\^\d+\]/g, "")
        .trim();

    if (picked.length === 0) {
      highlights.push(`- **[[${page.slug}|${page.title}]]**：${page.summary}`);
    } else if (picked.length === 1) {
      highlights.push(`- **[[${page.slug}|${page.title}]]**：${cleanSnippet(picked[0].text)}`);
    } else {
      highlights.push(`- **[[${page.slug}|${page.title}]]**`);
      for (const item of picked) {
        const prefix = item.heading ? `*(${item.heading})* ` : "";
        highlights.push(`  - ${prefix}${cleanSnippet(item.text)}`);
      }
    }
  }

  const answer = [
    isZh
      ? `基于知识库中 **${pages.length}** 篇已编译词条：`
      : `Based on **${pages.length}** compiled entries in your vault:`,
    "",
    ...highlights,
    "",
    isZh
      ? `> *提示：可在右上角「系统设置」中配置 OpenAI、Anthropic、Gemini 或本地 Ollama，启用神经向量与大模型多跳综合推理。*`
      : `> *Tip: Configure OpenAI, Anthropic, Gemini, or local Ollama in Settings for neural embeddings & multi-hop LLM synthesis.*`,
  ].join("\n");

  return {
    answer,
    citations: collectDeduplicatedCitations(pages, answer, 6),
    referencedPages: refPages,
    providerUsed: "local-heuristic",
    embeddingModel: meta?.embeddingModel,
    llmWarning,
  };
}
