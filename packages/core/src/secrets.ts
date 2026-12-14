// Secrets are removed before text is stored in a vault, sent to a model or
// written to a local log. The patterns remove too much on purpose: a lost
// sentence costs less than a leaked key.

const SECRET_PATTERNS: Array<[RegExp, string]> = [
  [/-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g, "[REDACTED_PRIVATE_KEY]"],
  [/\b(sk-[A-Za-z0-9_-]{16,}|sk-ant-[A-Za-z0-9_-]{16,}|sk_(?:live|test|proj)_[A-Za-z0-9]{8,})\b/g, "[REDACTED_API_KEY]"],
  [/\b(AIza[0-9A-Za-z_-]{20,})\b/g, "[REDACTED_GOOGLE_KEY]"],
  [/\b(github_pat_[A-Za-z0-9_]{22,}|gh[pousr]_[A-Za-z0-9]{20,})\b/g, "[REDACTED_GH_TOKEN]"],
  [/\b(glpat-[A-Za-z0-9_-]{20,})\b/g, "[REDACTED_TOKEN]"],
  [/\b(AKIA[0-9A-Z]{16})\b/g, "[REDACTED_AWS_KEY]"],
  [/\b(npm_[A-Za-z0-9]{36})\b/g, "[REDACTED_NPM_TOKEN]"],
  [/\b(hf_[A-Za-z0-9]{30,})\b/g, "[REDACTED_HF_TOKEN]"],
  [/\b(xox[baprs]-[A-Za-z0-9-]{16,})\b/g, "[REDACTED_SLACK_TOKEN]"],
  [/\b(whsec_[A-Za-z0-9]{24,})\b/g, "[REDACTED_WEBHOOK]"],
  [/\b(eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,})\b/g, "[REDACTED_JWT]"],
  [/(hooks\.slack\.com\/services\/[A-Za-z0-9/-]{20,})/g, "[REDACTED_WEBHOOK]"],
  [/(discord(?:app)?\.com\/api\/webhooks\/\d+\/[A-Za-z0-9_-]{20,})/gi, "[REDACTED_WEBHOOK]"],
  // Credentials inside a URL: postgres://user:pass@host/db
  [/(\b[a-z][a-z0-9+.-]*:\/\/)[^\s:@/"'`<>]+:[^\s@/"'`<>]+@/gi, "$1[REDACTED]@"],
  [/(Bearer\s+)[A-Za-z0-9._~+/=-]{20,}/gi, "$1[REDACTED_TOKEN]"],
  [/(sshpass\s+-p\s+["']?)[^\s"']+/gi, "$1[REDACTED]"],
  // A quoted key with a quoted value, as in JSON
  [
    /(["'`][^"'`\r\n]{0,60}(?:api[_-]?key|secret|passwd|password|pwd|token|credential|private[_-]?key|access[_-]?key)[^"'`\r\n]{0,60}["'`][ \t]*[:=][ \t]*)(["'`])((?:\\.|(?!\2)[^\\\r\n])*)\2/gi,
    "$1$2[REDACTED]$2",
  ],
  // A secret named at the start of a line owns the rest of that line, so a
  // value with spaces is removed whole. The keyword must not run into another
  // word: `tokenizer` stays, `AWS_SECRET_ACCESS_KEY` does not.
  [
    /(^[ \t]*(?:-[ \t]+)?(?:export[ \t]+)?[A-Za-z0-9_-]*(?:api[_-]?key|access[_-]?key|secret|passwd|password|pwd|token)(?![a-zA-Z])[A-Za-z0-9_-]*[ \t]*[:=][ \t]*)(["'`])((?:\\.|(?!\2)[^\\\r\n])*)\2/gim,
    "$1$2[REDACTED]$2",
  ],
  [
    /(^[ \t]*(?:-[ \t]+)?(?:export[ \t]+)?[A-Za-z0-9_-]*(?:api[_-]?key|access[_-]?key|secret|passwd|password|pwd|token)(?![a-zA-Z])[A-Za-z0-9_-]*[ \t]*[:=][ \t]*)(?=[^\s"'`\r\n])[^\r\n]*/gim,
    "$1[REDACTED]",
  ],
  // A secret mentioned inside a sentence
  [/((?:api[_-]?key|secret|passwd|password|pwd|token)\s*(?:[:=]|is\s+)\s*["'`]?)[^\s"',;，。]{4,}/gi, "$1[REDACTED]"],
  [/((?:登录密码|SSH\s*密码|管理密码|密码|口令|密钥|秘钥|访问令牌|令牌)\s*[：:=\s]+["'`]?)[^\s，,。；;）)》>]{3,}/gi, "$1[REDACTED]"],
  [/((?:登录密码|SSH\s*密码|管理密码|密码|口令|密钥|秘钥|访问令牌|令牌))([A-Za-z0-9!@#$%^&*_./+-]{4,})/gi, "$1[REDACTED]"],
];

const SERVER_CRED_CONTEXT_RE = /(密码|口令|登录名|root|ssh|端口\s*22|防火墙|管理页面|公网访问|password|passwd|credential)/i;
const PUBLIC_IPV4_RE = /\b(?!127\.0\.0\.1\b)(?!0\.0\.0\.0\b)(?!10\.\d+\.\d+\.\d+\b)(?!192\.168\.\d+\.\d+\b)(?:\d{1,3}\.){3}\d{1,3}\b/g;

/**
 * Scrubs API keys, tokens, private keys, and Chinese/English inline passwords & server login IPs
 * before any distilled text is staged, saved, or sent to an LLM.
 */
export function redactSecrets(input: string): string {
  let out = input;
  for (const [re, replacement] of SECRET_PATTERNS) {
    out = out.replace(re, replacement);
  }
  if (SERVER_CRED_CONTEXT_RE.test(out)) {
    out = out.replace(PUBLIC_IPV4_RE, "[REDACTED_IP]");
  }
  return out;
}
