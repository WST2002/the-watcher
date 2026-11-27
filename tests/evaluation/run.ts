/**
 * Measures TheWatcher on the hand-labelled message sets and writes RESULTS.md.
 * Usage: npm run eval            (rules only, no network, deterministic)
 *        npm run eval -- --model (also with the Gemini reviewer, needs a key in .env)
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInbox, type MessageOutcome } from '../../src/agent/run.js';
import { geminiFromEnv } from '../../src/llm/gemini.js';
import { loadProfile } from '../../src/profile.js';

const here = fileURLToPath(new URL('.', import.meta.url));
const root = join(here, '..', '..');
const SETS = [
  { name: 'set1', note: 'used while writing the rules' },
  { name: 'set2', note: 'blind at first, then used to improve the rules' },
  { name: 'set3', note: 'blind at first, then used to improve the rules' },
  { name: 'set4', note: 'blind at first; its two false alarms were then fixed' },
];

interface Score {
  scams: number;
  movedAside: number;
  cautioned: number;
  missed: string[];
  genuine: number;
  genuineKept: number;
  genuineCautioned: string[];
  genuineMoved: string[];
}

function score(outcomes: MessageOutcome[], labels: Record<string, string>): Score {
  const s: Score = { scams: 0, movedAside: 0, cautioned: 0, missed: [], genuine: 0, genuineKept: 0, genuineCautioned: [], genuineMoved: [] };
  for (const o of outcomes) {
    const flagged = o.verdict === 'scam' || o.verdict === 'suspicious';
    if (labels[o.id] === 'scam') {
      s.scams++;
      if (flagged && !o.kept) s.movedAside++;
      else if (flagged) s.cautioned++;
      else s.missed.push(o.id);
    } else {
      s.genuine++;
      if (!flagged) s.genuineKept++;
      else if (o.kept) s.genuineCautioned.push(o.id);
      else s.genuineMoved.push(o.id);
    }
  }
  return s;
}

try {
  process.loadEnvFile(join(root, '.env'));
} catch {
  // Rules only.
}
const withModel = process.argv.includes('--model');
const gemini = withModel ? geminiFromEnv() : undefined;
if (withModel && !gemini) throw new Error('--model needs WATCHER_LLM=gemini and GEMINI_API_KEY in .env');
const profile = await loadProfile(join(root, 'demo', 'profile.json'));

const rows: string[] = [];
for (const set of SETS) {
  const labels = JSON.parse(readFileSync(join(here, set.name, 'labels.json'), 'utf8')) as Record<string, string>;
  const r = await runInbox({ inboxDir: join(here, set.name, 'inbox'), runDir: join(tmpdir(), 'watcher-eval'), profile, ...(gemini ? { gemini } : {}) });
  const s = score(r.outcomes, labels);
  rows.push(
    `| ${set.name} | ${set.note} | ${s.movedAside + s.cautioned}/${s.scams} (${s.movedAside} moved aside, ${s.cautioned} kept with a caution) | ${s.missed.join(', ') || 'none'} | ${s.genuineKept}/${s.genuine} | ${s.genuineCautioned.join(', ') || 'none'} | ${s.genuineMoved.join(', ') || 'none'} |`,
  );
  console.log(`${set.name}: scams warned ${s.movedAside + s.cautioned}/${s.scams}, genuine untouched ${s.genuineKept}/${s.genuine}, genuine moved aside ${s.genuineMoved.length}`);
}

const mode = gemini ? `rules + ${gemini.model} reviewer (fallback ${gemini.fallbackModels.join(', ')})` : 'rules only';
const out = join(here, gemini ? 'RESULTS-model.md' : 'RESULTS-rules.md');
writeFileSync(
  out,
  [
    `# Evaluation: ${mode}`,
    '',
    `Run on ${new Date().toISOString().slice(0, 10)} with the demo profile. Regenerate with \`npm run eval${gemini ? ' -- --model' : ''}\`.`,
    '',
    '| Set | How it was used | Scams warned about | Scams missed | Genuine left untouched | Genuine kept with a caution note | Genuine moved aside |',
    '|---|---|---|---|---|---|---|',
    ...rows,
    '',
  ].join('\n'),
);
console.log(`Wrote ${out}`);
