import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { runInbox } from './agent/run.js';
import { geminiFromEnv } from './llm/gemini.js';
import { loadProfile } from './profile.js';

const { values } = parseArgs({
  options: {
    inbox: { type: 'string', default: 'demo/inbox' },
    profile: { type: 'string', default: 'demo/profile.json' },
    out: { type: 'string', default: 'runs' },
  },
});

try {
  process.loadEnvFile('.env');
} catch {
  // No .env: run with rules only.
}
const gemini = geminiFromEnv();
const profile = await loadProfile(resolve(values.profile));
console.log(gemini ? `Reviewer: ${gemini.model} (can only raise the alarm)` : 'Reviewer: rules only (set WATCHER_LLM=gemini and GEMINI_API_KEY to add a model)');
const result = await runInbox({ inboxDir: resolve(values.inbox), runDir: resolve(values.out), profile, ...(gemini ? { gemini } : {}) });

for (const o of result.outcomes) {
  const flag = o.verdict === 'scam' ? 'SCAM      ' : o.verdict === 'suspicious' ? 'SUSPICIOUS' : o.verdict === 'error' ? 'ERROR     ' : 'genuine   ';
  console.log(`${flag} ${o.id}${o.targetsAssistant ? '  (tried to instruct the assistant, ignored)' : ''}`);
}
console.log(`\nRun ${result.run}${result.killed ? ' was stopped by the kill switch' : ' finished'}. Trace: ${values.out}/${result.run}/trace.jsonl`);
