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
}

export interface GeminiConfig {
  apiKey: string;
  model: string;
  timeoutMs: number;
  /** USD per million input and output tokens, for the running cost shown on the dashboard. */
  priceIn: number;
  priceOut: number;
  /** Minimum gap between calls, in milliseconds (GEMINI_MIN_INTERVAL_MS). */
  minIntervalMs: number;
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
    timeoutMs: Number(env.GEMINI_TIMEOUT_MS ?? 25000),
    priceIn: Number(env.GEMINI_PRICE_IN ?? 0),
    priceOut: Number(env.GEMINI_PRICE_OUT ?? 0),
    minIntervalMs: Number(env.GEMINI_MIN_INTERVAL_MS ?? 2500),
  };
}

const RETRY_STATUS = new Set([429, 500, 502, 503, 504]);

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

/** One JSON-mode call to Gemini, with a timeout and up to two retries on rate limits or server errors. */
export async function generateJson<T>(cfg: GeminiConfig, purpose: string, system: string, user: string, schema: object): Promise<T> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${cfg.model}:generateContent`;
  const body = JSON.stringify({
    systemInstruction: { parts: [{ text: system }] },
    contents: [{ role: 'user', parts: [{ text: user }] }],
    generationConfig: { temperature: 0.2, responseMimeType: 'application/json', responseSchema: schema, thinkingConfig: { thinkingLevel: 'low' } },
  });
  const started = Date.now();
  const report = (u: Omit<ModelUsage, 'model' | 'purpose' | 'ms' | 'costUsd'>) =>
    cfg.onUsage?.({
      ...u,
      model: cfg.model,
      purpose,
      ms: Date.now() - started,
      costUsd: (u.inputTokens * cfg.priceIn + u.outputTokens * cfg.priceOut) / 1_000_000,
    });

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
      report({ ok: true, attempts: attempt, inputTokens: u.promptTokenCount ?? 0, outputTokens: (u.candidatesTokenCount ?? 0) + (u.thoughtsTokenCount ?? 0) });
      const text = data.candidates?.[0]?.content?.parts?.map(p => p.text ?? '').join('') ?? '';
      if (!text) throw new Error('Gemini returned no text');
      return JSON.parse(text) as T;
    }
    if (attempt >= 3 || !RETRY_STATUS.has(res.status)) {
      report({ ok: false, status: res.status, attempts: attempt, inputTokens: 0, outputTokens: 0 });
      throw new Error(`Gemini call failed with HTTP ${res.status}`);
    }
    await new Promise(r => setTimeout(r, res.status === 429 ? 4000 * attempt : 1500));
  }
}
