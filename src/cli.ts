import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { assertSandboxRecipient } from './agent/guard.js';
import { lockInbox, runInbox } from './agent/run.js';
import type { TraceEvent } from './agent/trace.js';
import { startDashboard } from './dashboard/server.js';
import { startForwarder } from './inbox/forward.js';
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
    forward: { type: 'boolean', default: false },
    'forward-port': { type: 'string', default: '4318' },
    'forward-host': { type: 'string', default: '127.0.0.1' },
    'skip-tour': { type: 'boolean', default: false },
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
const loaded = await loadProfile(resolve(values.profile)).catch((e: Error) => {
  console.error(e.message);
  process.exit(1);
});
// With a real mailbox, alerts go to the trusted contact's real (sandbox) address.
const profile = process.env.WATCHER_CONTACT_ADDRESS && mailboxCfg ? { ...loaded, contactAddress: process.env.WATCHER_CONTACT_ADDRESS } : loaded;
const inbox = values.inbox ?? (mailboxCfg ? 'mailbox-inbox' : 'demo/inbox');
// Only this user can open the folders that hold the family's messages.
mkdirSync(resolve(inbox), { recursive: true, mode: 0o700 });
const runDir = resolve(values.out);
mkdirSync(runDir, { recursive: true, mode: 0o700 });
if (existsSync(join(runDir, 'KILL'))) {
  console.error(`Kill switch is on (${join(values.out, 'KILL')}): delete that file to run TheWatcher again.`);
  process.exit(1);
}
// Watching your own folder: one copy only, or every scam would be alerted twice.
const unlock = values.watch && resolve(inbox) !== resolve('demo/inbox') ? lockInbox(resolve(inbox)) : () => {};
if (typeof unlock === 'string') {
  console.error(unlock);
  process.exit(1);
}
// Say now, not at the first scam, that a real address will be refused in this version.
try {
  assertSandboxRecipient(profile.contactAddress, profile.contactAddress);
} catch {
  console.warn(`Alerts to ${profile.contactAddress} will be refused: in this version alerts only go to a test mailbox (.test, .example, ethereal.email). Notes and the dashboard still work.`);
}
console.log(gemini ? `Reviewer: ${gemini.model} (can only raise the alarm)` : 'Reviewer: rules only (set WATCHER_LLM=gemini and GEMINI_API_KEY to add a model)');

if (values.forward && !values.watch) {
  console.error('--forward needs --watch: forwarded messages arrive while TheWatcher keeps watching the folder.');
  process.exit(1);
}
if (values.forward && (process.env.WATCHER_FORWARD_TOKEN ?? '').length < 16) {
  const given = (process.env.WATCHER_FORWARD_TOKEN ?? '').length;
  console.error(given
    ? `Forwarder token too short (${given} characters, need 16 or more): set a longer WATCHER_FORWARD_TOKEN in .env, without quotes, and put the same value in the phone app.`
    : 'No forwarder token: set WATCHER_FORWARD_TOKEN in .env to a random value of 16+ characters (no quotes), and put the same value in the phone app.');
  process.exit(1);
}
const stop = new AbortController();
// Ctrl+C and a service manager's stop (SIGTERM) both end the run cleanly: trace closed, folder lock released.
process.on('SIGINT', () => stop.abort());
process.on('SIGTERM', () => stop.abort());
const demo = resolve(inbox) === resolve('demo/inbox');
const dashboard = values.watch
  ? await startDashboard(Number(values.port), runDir, stop, { demo, tour: demo && !values['skip-tour'] && !values.forward, inboxDir: resolve(inbox), mail: Boolean(mailboxCfg) }).catch((e: Error) => {
      console.error(e.message);
      process.exit(1);
    })
  : undefined;
if (mailboxCfg) console.log(`Mailbox: ${mailboxCfg.user} (scams are moved to "${mailboxCfg.quarantineFolder}", alerts go to ${profile.contactAddress})`);
if (dashboard) console.log(`Watching ${inbox}. Live view and STOP button: ${dashboard.url}`);
const forwarder = values.forward
  ? await startForwarder({ port: Number(values['forward-port']), host: values['forward-host'], token: process.env.WATCHER_FORWARD_TOKEN ?? '', inboxDir: resolve(inbox) })
  : undefined;
if (forwarder) {
  // 0.0.0.0 is not an address a phone can use: print the ones it can.
  // Wi-Fi first: a phone reaches the computer over Wi-Fi, not over a virtual adapter.
  const nets = Object.entries(networkInterfaces()).flatMap(([name, list]) => (list ?? []).filter(n => n.family === 'IPv4' && !n.internal && !n.address.startsWith('169.254.')).map(n => ({ name, address: n.address })));
  const wifi = nets.filter(n => /wi-?fi|wlan|wlp|wireless|^en0$/i.test(n.name));
  const usable = wifi.length ? wifi : nets.filter(n => !/vethernet|virtualbox|vmware|docker|wsl|hyper-v|vbox|tailscale|zerotier/i.test(n.name));
  const lan = values['forward-host'] === '0.0.0.0' ? usable.map(n => `http://${n.address}:${values['forward-port']}/forward`) : [forwarder.url];
  console.log(`Phone forwarder: POST ${lan.join(' or ') || forwarder.url} (WhatsApp, Instagram and SMS notifications, token required)`);
  // Inside WSL that address is a virtual one; the phone needs the Windows address and a port forward.
  if (existsSync('/proc/version') && /microsoft/i.test(readFileSync('/proc/version', 'utf8'))) {
    console.log('Running inside WSL: a phone cannot reach this address. Use the Windows Wi-Fi address and forward the port (netsh interface portproxy), or run TheWatcher on Windows.');
  }
}

const told = new Set<string>();
/** Says once, in the terminal, when something outside TheWatcher is failing, so a silent rules-only run is never a surprise. */
const senders = new Map<string, string>();

function explain(t: TraceEvent): void {
  const r = t.result as { ok?: boolean; status?: number; exhaustedForMs?: number; model?: string } | undefined;
  // One live line per message, so whoever runs it sees each verdict as it happens.
  if (t.type === 'saw' && t.message) senders.set(t.message, String((t.input as { from?: string } | undefined)?.from ?? t.message));
  if (t.type === 'decided' && t.message) {
    const d = t.result as { verdict?: string; score?: number };
    console.log(`${new Date().toLocaleTimeString()}  ${(d.verdict ?? '?').toUpperCase().padEnd(10)} ${senders.get(t.message) ?? t.message}`);
  }
  let line: string | undefined;
  if (t.type === 'error' && t.tool === 'imap') line = `Mailbox: ${t.reason ?? 'could not fetch mail'}. Check MAILBOX_IMAP_HOST, MAILBOX_USER and MAILBOX_PASS in .env.`;
  else if (t.type === 'model-call' && r?.ok === false && r.exhaustedForMs) {
    line = `Model quota used up on ${r.model} for about ${Math.ceil(r.exhaustedForMs / 60_000)} min: trying the next model, then the rules.`;
  } else if (t.type === 'model-call' && r?.ok === false) {
    line = r.status === 400 || r.status === 401 || r.status === 403
      ? `Model refused the key (HTTP ${r.status}): check GEMINI_API_KEY in .env. Carrying on with rules only.`
      : `Model call failed${r.status ? ` (HTTP ${r.status})` : ''}: carrying on with the rules for that message.`;
  }
  if (line && !told.has(line)) {
    told.add(line);
    console.warn(line);
  }
}

if (dashboard && demo && !values['skip-tour'] && !values.forward) {
  console.log('Open the live view: a short tour explains the screen, then "Start the demo" checks the sample messages. (--skip-tour starts at once.)');
  await Promise.race([dashboard.started, new Promise(r => stop.signal.addEventListener('abort', r, { once: true }))]);
}

const result = await runInbox({
  inboxDir: resolve(inbox),
  runDir,
  profile,
  signal: stop.signal,
  ...(gemini ? { gemini } : {}),
  // Watching sends the family a summary once a day.
  ...(values.watch ? { watchMs: 2000, digestMs: 24 * 60 * 60_000 } : {}),
  // Your own folder is remembered across restarts; the bundled demo is checked afresh every time.
  remember: Boolean(values.watch) && !demo,
  // The live demo is paced so Protemon's reading, thinking and alarm can be seen; everything else runs at full speed.
  ...(values.watch && demo ? { paceMs: 450 } : {}),
  onTrace: t => {
    dashboard?.attach(t);
    t.onEvent(explain);
  },
  ...(mailboxCfg ? { mailbox: new Mailbox(mailboxCfg) } : {}),
});
unlock();

for (const o of result.outcomes) {
  const flag = o.verdict === 'scam' ? 'SCAM      ' : o.verdict === 'suspicious' ? 'SUSPICIOUS' : o.verdict === 'error' ? 'ERROR     ' : 'genuine   ';
  console.log(`${flag} ${o.id}${o.targetsAssistant ? '  (tried to instruct the assistant, ignored)' : ''}`);
}
console.log(`\nRun ${result.run}${result.killed ? ' was stopped by the kill switch' : ' finished'}. Trace: ${join(values.out, result.run, 'trace.jsonl')}`);
// An open dashboard tab keeps its live connection; drop it so the terminal comes back after STOP.
dashboard?.server.closeAllConnections();
dashboard?.server.close();
forwarder?.server.closeAllConnections();
forwarder?.server.close();
