export interface GeminiConfig {
  apiKey: string;
  model: string;
  timeoutMs: number;
  /** Aborts the pending call at once, e.g. when the kill switch is pressed. */
  signal?: AbortSignal;
}

export function geminiFromEnv(env: NodeJS.ProcessEnv = process.env): GeminiConfig | undefined {
  if (env.WATCHER_LLM !== 'gemini' || !env.GEMINI_API_KEY) return undefined;
  return { apiKey: env.GEMINI_API_KEY, model: env.GEMINI_MODEL ?? 'gemini-3.5-flash-lite', timeoutMs: Number(env.GEMINI_TIMEOUT_MS ?? 25000) };
}

const RETRY_STATUS = new Set([429, 500, 502, 503, 504]);

/** One JSON-mode call to Gemini, with a timeout and up to two retries on rate limits or server errors. */
export async function generateJson<T>(cfg: GeminiConfig, system: string, user: string, schema: object): Promise<T> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${cfg.model}:generateContent`;
  const body = JSON.stringify({
    systemInstruction: { parts: [{ text: system }] },
    contents: [{ role: 'user', parts: [{ text: user }] }],
    generationConfig: { temperature: 0.2, responseMimeType: 'application/json', responseSchema: schema, thinkingConfig: { thinkingLevel: 'low' } },
  });
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': cfg.apiKey },
      body,
      signal: cfg.signal ? AbortSignal.any([AbortSignal.timeout(cfg.timeoutMs), cfg.signal]) : AbortSignal.timeout(cfg.timeoutMs),
    });
    if (res.ok) {
      const data = (await res.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
      const text = data.candidates?.[0]?.content?.parts?.map(p => p.text ?? '').join('') ?? '';
      if (!text) throw new Error('Gemini returned no text');
      return JSON.parse(text) as T;
    }
    if (attempt >= 3 || !RETRY_STATUS.has(res.status)) throw new Error(`Gemini call failed with HTTP ${res.status}`);
    await new Promise(r => setTimeout(r, res.status === 429 ? 4000 * attempt : 1500));
  }
}
