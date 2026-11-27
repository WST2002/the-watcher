export interface ModelUsage {
  model: string;
  purpose: string;
  ok: boolean;
  status?: number;
  attempts: number;
  ms: number;
  inputTokens: number;
  outputTokens: number;
  /** Estimated from GEMINI_PRICE_IN / GEMINI_PRICE_OUT (USD per million tokens); 0 when no price is set. */
  costUsd: number;
  /** Set when this model's quota ran out, with how long until it resets. */
  exhaustedForMs?: number;
}

export interface GeminiConfig {
  apiKey: string;
  model: string;
  /** Tried in order when the main model's quota is used up (GEMINI_FALLBACK_MODELS, comma separated). */
  fallbackModels: string[];
  timeoutMs: number;
  /** USD per million input and output tokens, for the running cost shown on the dashboard. */
  priceIn: number;
  priceOut: number;
  /** Minimum gap between calls, in milliseconds (GEMINI_MIN_INTERVAL_MS). */
  minIntervalMs: number;
  /** API root; only changed to point tests at a local server. */
  baseUrl: string;
  /** Aborts the pending call at once, e.g. when the kill switch is pressed. */
  signal?: AbortSignal;
  /** Called after every call, so the run can log what each one cost. */
  onUsage?: (u: ModelUsage) => void;
}

export function geminiFromEnv(env: NodeJS.ProcessEnv = process.env): GeminiConfig | undefined {
  if (env.WATCHER_LLM !== 'gemini' || !env.GEMINI_API_KEY) return undefined;
  return {
    apiKey: env.GEMINI_API_KEY,
    model: env.GEMINI_MODEL ?? 'gemini-3.5-flash-lite',
    fallbackModels: (env.GEMINI_FALLBACK_MODELS ?? 'gemini-3.1-flash-lite').split(',').map(s => s.trim()).filter(Boolean),
    timeoutMs: Number(env.GEMINI_TIMEOUT_MS ?? 25000),
    priceIn: Number(env.GEMINI_PRICE_IN ?? 0),
    priceOut: Number(env.GEMINI_PRICE_OUT ?? 0),
    minIntervalMs: Number(env.GEMINI_MIN_INTERVAL_MS ?? 2500),
    baseUrl: env.GEMINI_BASE_URL ?? 'https://generativelanguage.googleapis.com',
  };
}

export class QuotaExhausted extends Error {}

const RETRY_STATUS = new Set([429, 500, 502, 503, 504]);
/** A 429 that asks us to wait longer than this is a daily quota, not a burst limit: do not wait. */
const LONG_WAIT_MS = 60_000;

/** Models whose quota ran out, and when they may be tried again. Shared by every call in the process. */
const exhaustedUntil = new Map<string, number>();

/** Spaces calls out so a free-tier key stays under its per-minute limit. */
let nextSlot = 0;
async function pace(minIntervalMs: number): Promise<void> {
  const now = Date.now();
  const wait = Math.max(0, nextSlot - now);
  nextSlot = Math.max(now, nextSlot) + minIntervalMs;
  if (wait) await new Promise(r => setTimeout(r, wait));
}

interface GeminiResponse {
  candidates?: { content?: { parts?: { text?: string }[] } }[];
  usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number };
}

interface GeminiError {
  error?: { message?: string; details?: { '@type'?: string; retryDelay?: string }[] };
}

/** How long a 429 asks us to wait, from RetryInfo ("41308s") or the message; 0 if it does not say. */
export function retryDelayMs(err: GeminiError): number {
  const info = err.error?.details?.find(d => d['@type']?.endsWith('RetryInfo'))?.retryDelay;
  if (info) return Math.round(parseFloat(info) * 1000);
  return /per day/i.test(err.error?.message ?? '') ? 24 * 3600_000 : 0;
}

/**
 * One JSON-mode call to Gemini: a timeout, up to two retries on short rate limits or server
 * errors, and no waiting at all on a used-up daily quota. Then it moves to the next fallback
 * model, and when every model is used up it fails at once so the caller can use rules only.
 */
export async function generateJson<T>(cfg: GeminiConfig, purpose: string, system: string, user: string, schema: object): Promise<T> {
  const body = JSON.stringify({
    systemInstruction: { parts: [{ text: system }] },
    contents: [{ role: 'user', parts: [{ text: user }] }],
    generationConfig: { temperature: 0.2, responseMimeType: 'application/json', responseSchema: schema, thinkingConfig: { thinkingLevel: 'low' } },
  });
  const started = Date.now();
  const report = (model: string, u: Omit<ModelUsage, 'model' | 'purpose' | 'ms' | 'costUsd'>) =>
    cfg.onUsage?.({
      ...u,
      model,
      purpose,
      ms: Date.now() - started,
      costUsd: (u.inputTokens * cfg.priceIn + u.outputTokens * cfg.priceOut) / 1_000_000,
    });

  for (const model of [cfg.model, ...cfg.fallbackModels]) {
    if ((exhaustedUntil.get(model) ?? 0) > Date.now()) continue;
    const url = `${cfg.baseUrl}/v1beta/models/${model}:generateContent`;
    for (let attempt = 1; ; attempt++) {
      await pace(cfg.minIntervalMs);
      cfg.signal?.throwIfAborted();
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': cfg.apiKey },
        body,
        signal: cfg.signal ? AbortSignal.any([AbortSignal.timeout(cfg.timeoutMs), cfg.signal]) : AbortSignal.timeout(cfg.timeoutMs),
      });
      if (res.ok) {
        const data = (await res.json()) as GeminiResponse;
        const u = data.usageMetadata ?? {};
        report(model, { ok: true, attempts: attempt, inputTokens: u.promptTokenCount ?? 0, outputTokens: (u.candidatesTokenCount ?? 0) + (u.thoughtsTokenCount ?? 0) });
        const text = data.candidates?.[0]?.content?.parts?.map(p => p.text ?? '').join('') ?? '';
        if (!text) throw new Error('Gemini returned no text');
        return JSON.parse(text) as T;
      }
      const wait = res.status === 429 ? retryDelayMs((await res.json().catch(() => ({}))) as GeminiError) : 0;
      if (wait > LONG_WAIT_MS) {
        exhaustedUntil.set(model, Date.now() + wait);
        report(model, { ok: false, status: res.status, attempts: attempt, inputTokens: 0, outputTokens: 0, exhaustedForMs: wait });
        break;
      }
      if (attempt >= 3 || !RETRY_STATUS.has(res.status)) {
        report(model, { ok: false, status: res.status, attempts: attempt, inputTokens: 0, outputTokens: 0 });
        throw new Error(`Gemini call failed with HTTP ${res.status}`);
      }
      await new Promise(r => setTimeout(r, res.status === 429 ? Math.max(wait, 4000 * attempt) : 1500));
    }
  }
  throw new QuotaExhausted('Every Gemini model in the list has used up its quota; continuing with rules only');
}
