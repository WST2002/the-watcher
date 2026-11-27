import { existsSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { runInbox } from './agent/run.js';
import { startDashboard } from './dashboard/server.js';
import { geminiFromEnv } from './llm/gemini.js';
import { loadProfile } from './profile.js';

const { values } = parseArgs({
  options: {
    inbox: { type: 'string', default: 'demo/inbox' },
    profile: { type: 'string', default: 'demo/profile.json' },
    out: { type: 'string', default: 'runs' },
    watch: { type: 'boolean', default: false },
    port: { type: 'string', default: '4317' },
  },
});

try {
  process.loadEnvFile('.env');
} catch {
  // No .env: run with rules only.
}
const gemini = geminiFromEnv();
const profile = await loadProfile(resolve(values.profile));
const runDir = resolve(values.out);
mkdirSync(runDir, { recursive: true });
if (existsSync(join(runDir, 'KILL'))) {
  console.error(`Kill switch is on (${join(values.out, 'KILL')}): delete that file to run TheWatcher again.`);
  process.exit(1);
}
console.log(gemini ? `Reviewer: ${gemini.model} (can only raise the alarm)` : 'Reviewer: rules only (set WATCHER_LLM=gemini and GEMINI_API_KEY to add a model)');

const stop = new AbortController();
process.on('SIGINT', () => stop.abort());
const dashboard = values.watch ? await startDashboard(Number(values.port), runDir, stop) : undefined;
if (dashboard) console.log(`Watching ${values.inbox}. Live view and STOP button: ${dashboard.url}`);

const result = await runInbox({
  inboxDir: resolve(values.inbox),
  runDir,
  profile,
  signal: stop.signal,
  ...(gemini ? { gemini } : {}),
  ...(values.watch ? { watchMs: 2000 } : {}),
  ...(dashboard ? { onTrace: t => dashboard.attach(t) } : {}),
});

for (const o of result.outcomes) {
  const flag = o.verdict === 'scam' ? 'SCAM      ' : o.verdict === 'suspicious' ? 'SUSPICIOUS' : o.verdict === 'error' ? 'ERROR     ' : 'genuine   ';
  console.log(`${flag} ${o.id}${o.targetsAssistant ? '  (tried to instruct the assistant, ignored)' : ''}`);
}
console.log(`\nRun ${result.run}${result.killed ? ' was stopped by the kill switch' : ' finished'}. Trace: ${values.out}/${result.run}/trace.jsonl`);
dashboard?.server.close();
