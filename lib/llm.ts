import { createOpenAI } from '@ai-sdk/openai';
import { createGoogleGenerativeAI } from '@ai-sdk/google';
import type { LanguageModel } from 'ai';

export type LlmRole = 'scout' | 'writer' | 'critic';

export interface LlmCandidate {
  /** Stable label for logs, e.g. google:gemini-2.5-flash */
  label: string;
  model: LanguageModel;
}

const OPENAI_COMPATIBLE_BASE_URLS: Record<string, string> = {
  groq: 'https://api.groq.com/openai/v1',
  openrouter: 'https://openrouter.ai/api/v1',
  github: 'https://models.github.ai/inference',
};

function firstEnv(...names: string[]): string | undefined {
  for (const n of names) {
    const v = process.env[n];
    if (v) return v;
  }
  return undefined;
}

function isGooglePrimary(): boolean {
  const baseUrl = process.env.LLM_BASE_URL || '';
  return baseUrl.includes('generativelanguage.googleapis.com') || process.env.LLM_PROVIDER === 'google';
}

function primaryModelName(role: LlmRole): string {
  const fallback = process.env.LLM_MODEL || 'gpt-4o-mini';
  if (role === 'scout') return process.env.SCOUT_MODEL || fallback;
  if (role === 'critic') return process.env.CRITIC_MODEL || process.env.WRITER_MODEL || fallback;
  return process.env.WRITER_MODEL || fallback;
}

function googleModel(model: string, isPrimary: boolean): LanguageModel | null {
  const apiKey = isPrimary
    ? firstEnv('LLM_API_KEY', 'GOOGLE_GENERATIVE_AI_API_KEY', 'GEMINI_API_KEY', 'GOOGLE_API_KEY')
    : firstEnv('GOOGLE_GENERATIVE_AI_API_KEY', 'GEMINI_API_KEY', 'GOOGLE_API_KEY');
  if (!apiKey) return null;
  const google = createGoogleGenerativeAI({ apiKey });
  return google(model);
}

/** Builds a model for a named provider, or null when its free-tier credentials are missing. */
function providerModel(provider: string, model: string, isPrimary = false): LanguageModel | null {
  const p = provider.toLowerCase();
  if (p === 'google' || p === 'gemini') return googleModel(model, isPrimary);

  if (p === 'cloudflare') {
    const account = process.env.CLOUDFLARE_ACCOUNT_ID;
    const token = process.env.CLOUDFLARE_API_TOKEN;
    if (!account || !token) return null;
    const cf = createOpenAI({
      apiKey: token,
      baseURL: `https://api.cloudflare.com/client/v4/accounts/${account}/ai/v1`,
    });
    return cf.chat(model);
  }

  if (p in OPENAI_COMPATIBLE_BASE_URLS) {
    const baseURL = OPENAI_COMPATIBLE_BASE_URLS[p];
    const key = firstEnv(`${p.toUpperCase()}_API_KEY`, p === 'github' ? 'GITHUB_TOKEN' : `${p.toUpperCase()}_KEY`);
    if (!key) return null;
    const client = createOpenAI({ apiKey: key, baseURL });
    return client.chat(model);
  }

  // Generic OpenAI-compatible primary ("openai", "compatible", anything else)
  const apiKey = firstEnv('LLM_API_KEY');
  if (!apiKey) return null;
  const baseURL = process.env.LLM_BASE_URL || undefined;
  const client = createOpenAI({ apiKey, baseURL });
  return client.chat(model);
}

function parseChain(): Array<{ provider: string; model: string }> {
  const raw = process.env.LLM_CHAIN || '';
  const out: Array<{ provider: string; model: string }> = [];
  for (const entry of raw.split(';').map((s) => s.trim()).filter(Boolean)) {
    const idx = entry.indexOf(':');
    if (idx > 0) {
      const maybeProvider = entry.slice(0, idx);
      const known = ['google', 'gemini', 'groq', 'openrouter', 'cloudflare', 'github', 'openai'];
      if (known.includes(maybeProvider.toLowerCase())) {
        out.push({ provider: maybeProvider, model: entry.slice(idx + 1) });
        continue;
      }
    }
    // Bare model name → uses the primary provider
    out.push({ provider: isGooglePrimary() ? 'google' : 'openai', model: entry });
  }
  return out;
}

/**
 * Ordered free-first candidates for a role: the primary provider with the role's
 * model, then any LLM_CHAIN fallbacks whose keys are present. Never throws for an
 * unset optional fallback key.
 */
export function llmModels(role: LlmRole = 'writer'): LlmCandidate[] {
  const candidates: LlmCandidate[] = [];
  const seen = new Set<string>();

  const add = (provider: string, model: string, isPrimary = false) => {
    const label = `${provider}:${model}`;
    if (seen.has(label)) return;
    const m = providerModel(provider, model, isPrimary);
    if (!m) return;
    seen.add(label);
    candidates.push({ label, model: m });
  };

  add(isGooglePrimary() ? 'google' : 'openai', primaryModelName(role), true);
  for (const { provider, model } of parseChain()) add(provider, model);

  if (!candidates.length) {
    throw new Error('No LLM provider configured — set LLM_API_KEY (and LLM_MODEL), or a free provider key + LLM_CHAIN');
  }
  return candidates;
}

/** Primary model for direct use with the AI SDK. */
export function llm(role: LlmRole = 'writer'): LanguageModel {
  return llmModels(role)[0].model;
}

/**
 * Runs a generateText call, falling back through the free provider chain on any
 * error (429 quota, 503 capacity, bad model id...). The last error is rethrown.
 */
export async function generateWithFallback<T>(
  role: LlmRole,
  run: (model: LanguageModel) => Promise<T>,
): Promise<T> {
  const candidates = llmModels(role);
  let lastError: unknown;
  for (const candidate of candidates) {
    try {
      return await run(candidate.model);
    } catch (e) {
      lastError = e;
      console.warn(`[llm] ${role} failed on ${candidate.label}:`, e instanceof Error ? e.message : String(e));
    }
  }
  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}
