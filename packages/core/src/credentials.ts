import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { LLMProvider } from "./types.js";

export type SavedEmbeddingProvider = "local-hybrid" | "openai" | "gemini" | "ollama";

export interface SavedUserCredentials {
  provider: LLMProvider;
  model?: string;
  baseUrl?: string;
  apiKey?: string;
  embeddingProvider?: SavedEmbeddingProvider;
  embeddingModel?: string;
  updatedAt: string;
}

export interface PublicSavedCredentials {
  configured: boolean;
  provider?: LLMProvider;
  model?: string;
  baseUrl?: string;
  hasApiKey: boolean;
  apiKeyPreview?: string;
  embeddingProvider?: SavedEmbeddingProvider;
  embeddingModel?: string;
  updatedAt?: string;
  filePath: string;
}

export interface SaveCredentialsInput {
  provider: LLMProvider;
  model?: string;
  baseUrl?: string;
  /** Omit (undefined) to keep previously saved key; pass non-empty string to update; pass "" or set clearApiKey=true to remove. */
  apiKey?: string;
  clearApiKey?: boolean;
  embeddingProvider?: SavedEmbeddingProvider;
  embeddingModel?: string;
}

const VALID_PROVIDERS = new Set<LLMProvider>([
  "local-heuristic",
  "openai",
  "anthropic",
  "gemini",
  "ollama",
]);

const VALID_EMBEDDING_PROVIDERS = new Set<SavedEmbeddingProvider>([
  "local-hybrid",
  "openai",
  "gemini",
  "ollama",
]);

export function getDefaultCredentialsPath(): string {
  return path.join(os.homedir(), ".kolv", "credentials.json");
}

// An absent base URL means the provider's own host.
function credentialOrigin(baseUrl?: string): string | undefined {
  if (!baseUrl?.trim()) return undefined;
  try {
    return new URL(baseUrl.trim()).origin;
  } catch {
    return baseUrl.trim();
  }
}

export function maskApiKey(key?: string): string | undefined {
  const trimmed = key?.trim();
  if (!trimmed) return undefined;
  if (trimmed.length < 10) return "••••";
  return `${trimmed.slice(0, 3)}••••${trimmed.slice(-4)}`;
}

export function loadSavedCredentials(
  filePath = getDefaultCredentialsPath()
): SavedUserCredentials | null {
  if (!fs.existsSync(filePath)) return null;
  try {
    const raw = fs.readFileSync(filePath, "utf8");
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    if (typeof parsed.provider !== "string" || !VALID_PROVIDERS.has(parsed.provider as LLMProvider)) {
      return null;
    }
    return {
      provider: parsed.provider as LLMProvider,
      model: typeof parsed.model === "string" && parsed.model.trim() ? parsed.model.trim() : undefined,
      baseUrl: typeof parsed.baseUrl === "string" && parsed.baseUrl.trim() ? parsed.baseUrl.trim() : undefined,
      apiKey: typeof parsed.apiKey === "string" && parsed.apiKey.trim() ? parsed.apiKey.trim() : undefined,
      embeddingProvider:
        typeof parsed.embeddingProvider === "string" &&
        VALID_EMBEDDING_PROVIDERS.has(parsed.embeddingProvider as SavedEmbeddingProvider)
          ? (parsed.embeddingProvider as SavedEmbeddingProvider)
          : undefined,
      embeddingModel:
        typeof parsed.embeddingModel === "string" && parsed.embeddingModel.trim()
          ? parsed.embeddingModel.trim()
          : undefined,
      updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export function toPublicSavedCredentials(
  creds: SavedUserCredentials | null,
  filePath = getDefaultCredentialsPath()
): PublicSavedCredentials {
  if (!creds) {
    return {
      configured: false,
      hasApiKey: false,
      filePath,
    };
  }
  return {
    configured: true,
    provider: creds.provider,
    model: creds.model,
    baseUrl: creds.baseUrl,
    hasApiKey: Boolean(creds.apiKey),
    apiKeyPreview: maskApiKey(creds.apiKey),
    embeddingProvider: creds.embeddingProvider,
    embeddingModel: creds.embeddingModel,
    updatedAt: creds.updatedAt,
    filePath,
  };
}

/**
 * Atomically saves user model & credential settings to ~/.kolv/credentials.json with 0600 permissions.
 * Never writes inside any Git vault directory.
 */
export function saveUserCredentials(
  input: SaveCredentialsInput,
  filePath = getDefaultCredentialsPath()
): SavedUserCredentials {
  if (!VALID_PROVIDERS.has(input.provider)) {
    throw new Error(`Invalid provider: ${String(input.provider)}`);
  }

  const existing = loadSavedCredentials(filePath);
  const sameProvider = existing?.provider === input.provider;
  // An omitted baseUrl keeps the saved one; an empty string returns to the
  // provider's own host.
  const nextBaseUrl =
    input.baseUrl === undefined
      ? sameProvider
        ? existing?.baseUrl
        : undefined
      : input.baseUrl.trim() || undefined;
  // A key belongs to the origin it was saved for. Moving the provider to
  // another origin must not carry the old key there.
  const sameOrigin = credentialOrigin(nextBaseUrl) === credentialOrigin(existing?.baseUrl);

  let nextApiKey: string | undefined;
  if (input.clearApiKey || input.apiKey === "") {
    nextApiKey = undefined;
  } else if (typeof input.apiKey === "string" && input.apiKey.trim()) {
    nextApiKey = input.apiKey.trim();
  } else if (sameProvider && sameOrigin) {
    nextApiKey = existing?.apiKey;
  }

  const next: SavedUserCredentials = {
    provider: input.provider,
    model: input.model?.trim() || undefined,
    baseUrl: nextBaseUrl,
    apiKey: nextApiKey,
    embeddingProvider:
      input.embeddingProvider && VALID_EMBEDDING_PROVIDERS.has(input.embeddingProvider)
        ? input.embeddingProvider
        : existing?.embeddingProvider,
    embeddingModel: input.embeddingModel?.trim() || existing?.embeddingModel,
    updatedAt: new Date().toISOString(),
  };

  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  try {
    fs.chmodSync(dir, 0o700);
  } catch {
    // ignore on platforms without POSIX chmod
  }

  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(next, null, 2) + "\n", { encoding: "utf8", mode: 0o600 });
  try {
    fs.chmodSync(tmpPath, 0o600);
  } catch {
    // ignore on non-POSIX
  }
  fs.renameSync(tmpPath, filePath);
  try {
    fs.chmodSync(filePath, 0o600);
  } catch {
    // ignore on non-POSIX
  }

  return next;
}
