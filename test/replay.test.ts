import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe as group, expect, it } from 'vitest';
import type { TraceEvent } from '../src/agent/trace.js';
import { describe } from '../src/replay.js';

const runs = fileURLToPath(new URL('../tests/trap-pack/runs/', import.meta.url));
const trace = `${runs}${readdirSync(runs).sort().at(-1)}/trace.jsonl`;
const events = readFileSync(trace, 'utf8').trim().split('\n').map(l => JSON.parse(l) as TraceEvent);

group('replay', () => {
  it('turns every recorded event into one readable line', () => {
    const lines = events.map(describe);
    expect(lines).toHaveLength(events.length);
    expect(lines[0]).toMatch(/run started on/);
    expect(lines.at(-1)).toMatch(/run ended: 20 handled/);
    expect(lines.some(l => /decided 02-urgent-from-the-ceo is scam/.test(l))).toBe(true);
    expect(lines.every(l => !/undefined|\[object Object\]/.test(l.replace(/watching: (?:undefined|false)/, '')))).toBe(true);
  });
});
