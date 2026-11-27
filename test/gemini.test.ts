import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type GeminiConfig, generateJson, type ModelUsage, QuotaExhausted, retryDelayMs } from '../src/llm/gemini.js';

/** A local stand-in for the Gemini endpoint that answers like the real API does. */
const hits: Record<string, number> = {};
let server: Server;
let baseUrl = '';

const ok = (text: string) => JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }], usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5 } });
const quota = (delay: string) =>
  JSON.stringify({
    error: {
      code: 429,
      message: 'Quota exceeded: Generate content requests per day limit exceeded on Free Tier.',
      details: [{ '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: delay }],
    },
  });

beforeAll(async () => {
  server = createServer((req, res) => {
    const model = /models\/([^:]+):/.exec(req.url ?? '')?.[1] ?? '';
    hits[model] = (hits[model] ?? 0) + 1;
    req.resume();
    req.on('end', () => {
      if (model.startsWith('daily-')) res.writeHead(429).end(quota('41308s'));
      else if (model === 'burst' && hits[model] === 1) res.writeHead(429).end(quota('1s'));
      else res.writeHead(200, { 'content-type': 'application/json' }).end(ok('{"verdict":"scam"}'));
    });
  });
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => server.close());

const cfg = (model: string, fallbackModels: string[], usage: ModelUsage[]): GeminiConfig => ({
  apiKey: 'test', model, fallbackModels, timeoutMs: 5000, priceIn: 0, priceOut: 0, minIntervalMs: 0, baseUrl, onUsage: u => usage.push(u),
});

describe('Gemini client', () => {
  it('reads how long a 429 asks to wait', () => {
    expect(retryDelayMs(JSON.parse(quota('41308s')))).toBe(41_308_000);
    expect(retryDelayMs({ error: { message: 'per day limit' } })).toBe(24 * 3600_000);
    expect(retryDelayMs({})).toBe(0);
  });

  it('does not wait out a daily quota: it moves to the fallback model at once', async () => {
    const usage: ModelUsage[] = [];
    const started = Date.now();
    const r = await generateJson<{ verdict: string }>(cfg('daily-a', ['good-b'], usage), 'review:x', 's', 'u', {});
    expect(r.verdict).toBe('scam');
    expect(Date.now() - started).toBeLessThan(3000);
    expect(usage.map(u => [u.model, u.ok])).toEqual([['daily-a', false], ['good-b', true]]);
    expect(usage[0]?.exhaustedForMs).toBe(41_308_000);
  });

  it('skips a model it already knows is used up', async () => {
    const before = hits['daily-a'];
    await generateJson(cfg('daily-a', ['good-b'], []), 'review:y', 's', 'u', {});
    expect(hits['daily-a']).toBe(before);
  });

  it('fails fast when every model is used up, so the run can go on with rules', async () => {
    const started = Date.now();
    await expect(generateJson(cfg('daily-c', ['daily-d'], []), 'review:z', 's', 'u', {})).rejects.toBeInstanceOf(QuotaExhausted);
    expect(Date.now() - started).toBeLessThan(3000);
  });

  it('waits out a short burst limit and retries the same model', async () => {
    const usage: ModelUsage[] = [];
    const r = await generateJson<{ verdict: string }>(cfg('burst', [], usage), 'review:w', 's', 'u', {});
    expect(r.verdict).toBe('scam');
    expect(usage.at(-1)?.attempts).toBe(2);
  }, 15000);
});
