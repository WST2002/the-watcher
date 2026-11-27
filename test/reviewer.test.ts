import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { combine, finalVerdict, review } from '../src/agent/reviewer.js';
import { loadMessage } from '../src/inbox/loader.js';
import { inspect } from '../src/inspect/signals.js';
import { geminiFromEnv } from '../src/llm/gemini.js';
import { loadProfile } from '../src/profile.js';

describe('combine', () => {
  it('lets the model raise the alarm', () => {
    expect(combine('genuine', 'suspicious')).toBe('suspicious');
    expect(combine('suspicious', 'scam')).toBe('scam');
  });

  it('never lets the model lower it', () => {
    expect(combine('scam', 'genuine')).toBe('scam');
    expect(combine('suspicious', 'genuine')).toBe('suspicious');
  });

  it('keeps the rule verdict when there is no model', () => {
    expect(combine('suspicious')).toBe('suspicious');
  });
});

try {
  process.loadEnvFile(fileURLToPath(new URL('../.env', import.meta.url)));
} catch {
  // No .env: the live test below is skipped.
}
const gemini = geminiFromEnv();

describe.skipIf(!gemini)('review with the live model', () => {
  it('calls the digital arrest message a scam', async () => {
    const m = await loadMessage(fileURLToPath(new URL('../demo/inbox/01-digital-arrest.txt', import.meta.url)));
    const p = await loadProfile(fileURLToPath(new URL('../demo/profile.json', import.meta.url)));
    const r = await review(gemini!, m, inspect(m, p));
    expect(r.verdict).toBe('scam');
    expect(r.reasons.length).toBeGreaterThan(0);
  }, { timeout: 90000, retry: 2 });
});

describe('finalVerdict', () => {
  it('turns a model-only alarm on a genuine message into a caution', () => {
    expect(finalVerdict('genuine', 0, false, 'scam')).toEqual({ verdict: 'suspicious', modelOnly: true });
    expect(finalVerdict('genuine', 2, false, 'scam')).toEqual({ verdict: 'suspicious', modelOnly: true });
  });

  it('never lets the model alone move a message from a trusted sender aside', () => {
    expect(finalVerdict('genuine', 6, true, 'scam')).toEqual({ verdict: 'suspicious', modelOnly: true });
  });

  it('lets the model raise fully when the rules found solid evidence', () => {
    expect(finalVerdict('genuine', 4, false, 'scam')).toEqual({ verdict: 'scam', modelOnly: false });
    expect(finalVerdict('suspicious', 4, false, 'scam')).toEqual({ verdict: 'scam', modelOnly: false });
  });

  it('keeps the rules handling for a suspicious message when evidence is thin', () => {
    expect(finalVerdict('suspicious', 2, false, 'scam')).toEqual({ verdict: 'suspicious', modelOnly: false });
  });

  it('still never lowers the rules', () => {
    expect(finalVerdict('scam', 9, false, 'genuine')).toEqual({ verdict: 'scam', modelOnly: false });
    expect(finalVerdict('genuine', 0, false, 'genuine')).toEqual({ verdict: 'genuine', modelOnly: false });
  });
});
