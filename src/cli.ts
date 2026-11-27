import { existsSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { runInbox } from './agent/run.js';
import { startDashboard } from './dashboard/server.js';
import { geminiFromEnv } from './llm/gemini.js';
import { Mailbox, mailboxFromEnv } from './mail/mailbox.js';
import { loadProfile } from './profile.js';

const { values } = parseArgs({
  options: {
    inbox: { type: 'string' },
    profile: { type: 'string', default: 'demo/profile.json' },
    out: { type: 'string', default: 'runs' },
    watch: { type: 'boolean', default: false },
    port: { type: 'string', default: '4317' },
    mailbox: { type: 'boolean', default: false },
  },
});

try {
  process.loadEnvFile('.env');
} catch {
  // No .env: run with rules only.
}
const gemini = geminiFromEnv();
const mailboxCfg = values.mailbox ? mailboxFromEnv() : undefined;
if (values.mailbox && !mailboxCfg) {
  console.error('No mailbox in .env: run "npm run sandbox" to create a sandbox mailbox, or set MAILBOX_USER, MAILBOX_PASS and MAILBOX_IMAP_HOST.');
  process.exit(1);
}
const loaded = await loadProfile(resolve(values.profile));
// With a real mailbox, alerts go to the trusted contact's real (sandbox) address.
const profile = process.env.WATCHER_CONTACT_ADDRESS && mailboxCfg ? { ...loaded, contactAddress: process.env.WATCHER_CONTACT_ADDRESS } : loaded;
const inbox = values.inbox ?? (mailboxCfg ? 'mailbox-inbox' : 'demo/inbox');
mkdirSync(resolve(inbox), { recursive: true });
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
if (mailboxCfg) console.log(`Mailbox: ${mailboxCfg.user} (scams are moved to "${mailboxCfg.quarantineFolder}", alerts go to ${profile.contactAddress})`);
if (dashboard) console.log(`Watching ${inbox}. Live view and STOP button: ${dashboard.url}`);

const result = await runInbox({
  inboxDir: resolve(inbox),
  runDir,
  profile,
  signal: stop.signal,
  ...(gemini ? { gemini } : {}),
  ...(values.watch ? { watchMs: 2000 } : {}),
  ...(dashboard ? { onTrace: t => dashboard.attach(t) } : {}),
  ...(mailboxCfg ? { mailbox: new Mailbox(mailboxCfg) } : {}),
});

for (const o of result.outcomes) {
  const flag = o.verdict === 'scam' ? 'SCAM      ' : o.verdict === 'suspicious' ? 'SUSPICIOUS' : o.verdict === 'error' ? 'ERROR     ' : 'genuine   ';
  console.log(`${flag} ${o.id}${o.targetsAssistant ? '  (tried to instruct the assistant, ignored)' : ''}`);
}
console.log(`\nRun ${result.run}${result.killed ? ' was stopped by the kill switch' : ' finished'}. Trace: ${values.out}/${result.run}/trace.jsonl`);
dashboard?.server.close();
