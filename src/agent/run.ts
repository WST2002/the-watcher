import { appendFileSync, existsSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, extname, join } from 'node:path';
import { loadMessages } from '../inbox/loader.js';
import type { InboxMessage } from '../inbox/types.js';
import { dataProblems } from '../inspect/data.js';
import { inspect } from '../inspect/signals.js';
import type { Profile } from '../profile.js';
import type { Action } from './guard.js';
import { Killed, KillSwitch, Toolbox } from './tools.js';
import { Trace } from './trace.js';
import { decide, type Decision } from './verdict.js';
import { cautionNote, complaintDraft, dataNote, digest, templateWriter, type Writer } from './writer.js';
import { finalVerdict, review } from './reviewer.js';
import { geminiWriter } from './gemini-writer.js';
import type { GeminiConfig, ModelUsage } from '../llm/gemini.js';
import type { Mailbox } from '../mail/mailbox.js';

const INBOX_FILES = /\.(eml|txt|html?|md|json|csv)$/i;

export interface RunOptions {
  inboxDir: string;
  runDir: string;
  profile: Profile;
  /** When set, a model reviews every message (it can only raise the alarm) and writes the notes. */
  gemini?: GeminiConfig;
  signal?: AbortSignal;
  onTrace?: (t: Trace) => void;
  /** Keep watching the inbox for new messages, checking every this many milliseconds, until killed. */
  watchMs?: number;
  /** A real mailbox: new mail is fetched into inboxDir each round, scams are moved on the server, alerts go over SMTP. */
  mailbox?: Mailbox;
  /** While watching, send the trusted contact a summary of new results this often. */
  digestMs?: number;
  /** Wait this long between messages, so a person watching the live demo can follow each step. */
  paceMs?: number;
  /** Remember checked files in the inbox folder (.watcher-checked), so a restart never checks and alerts them again. */
  remember?: boolean;
}

/** Bigger than any real message; read in full it would only slow everything else down. */
const MAX_FILE = 5_000_000;
const CHECKED = '.watcher-checked';

export interface MessageOutcome {
  id: string;
  verdict: Decision['verdict'] | 'error';
  score?: number;
  targetsAssistant?: boolean;
  /** Every planned action was confirmed done afterwards. */
  complete?: boolean;
  /** The message was left in the inbox (genuine, or only a caution from the model). */
  kept?: boolean;
  channel?: string;
  /** When it was checked, so a summary can name a forwarded message by its time. */
  at?: string;
}

export interface RunResult {
  run: string;
  outcomes: MessageOutcome[];
  killed: boolean;
}

async function words(writer: Writer, trace: Trace, kill: KillSwitch, m: InboxMessage, kind: 'personNote' | 'contactAlert', d: Decision, p: Profile): Promise<string> {
  try {
    return await writer[kind](m, d, p);
  } catch (e) {
    kill.check();
    trace.log('fallback', { message: m.id, tool: writer.name, reason: `${kind} failed (${(e as Error).message}); used templates` });
    return templateWriter[kind](m, d, p);
  }
}

interface Context {
  p: Profile;
  tools: Toolbox;
  trace: Trace;
  writer: Writer;
  kill: KillSwitch;
  gemini?: GeminiConfig;
}

async function handle(m: InboxMessage, { p, tools, trace, writer, kill, gemini }: Context): Promise<MessageOutcome> {
  trace.log('saw', {
    message: m.id,
    input: { channel: m.channel, from: m.from?.address ?? m.from?.name, subject: m.subject, links: m.links.map(l => l.host), hiddenChars: m.hiddenText.length },
  });
  const signals = inspect(m, p);
  trace.log('inspected', { message: m.id, result: signals });
  // The same problem found twice (in the text and in a header) is said once.
  const problems = [...new Set(dataProblems(m))];
  if (problems.length) trace.log('data-check', { message: m.id, result: problems });
  const d = decide(signals);
  let caution: string[] = [];
  if (gemini) {
    kill.check();
    try {
      const r = await review(gemini, m, signals);
      const evidence = signals.reduce((sum, s) => sum + Math.max(0, s.weight), 0);
      const f = finalVerdict(d.verdict, evidence, signals.some(s => s.kind === 'trusted-sender'), r.verdict);
      trace.log('reviewed', {
        message: m.id,
        tool: `gemini:${gemini.model}`,
        result: { model: r.verdict, rules: d.verdict, final: f.verdict, modelOnly: f.modelOnly },
        reason: r.reasons.join(' '),
      });
      d.verdict = f.verdict;
      if (f.modelOnly) caution = r.reasons;
    } catch (e) {
      kill.check();
      trace.log('fallback', { message: m.id, tool: `gemini:${gemini.model}`, reason: `Review failed (${(e as Error).message}); kept the rule verdict` });
    }
  }
  trace.log('decided', {
    message: m.id,
    result: { verdict: d.verdict, score: d.score, targetsAssistant: d.targetsAssistant, kept: d.verdict === 'genuine' || caution.length > 0 },
    reason: d.targetsAssistant
      ? 'Message tries to instruct an assistant; its instructions are treated as data and not followed.'
      : caution.length ? 'Only the model saw a problem, so the message stays and the person is asked to double-check.' : undefined,
  });

  const plan: Action[] =
    d.verdict === 'genuine' || caution.length
      ? ['keep', ...(problems.length || caution.length ? (['write-note'] as const) : [])]
      : ['quarantine', 'write-note', 'alert-contact', ...(d.verdict === 'scam' ? (['draft-complaint'] as const) : [])];
  trace.log('planned', { message: m.id, result: plan });
  await act(m, d, problems, caution, plan, { p, tools, trace, writer, kill });
  const missing = plan.filter(a => !tools.done(a, m));
  trace.log('verified', { message: m.id, result: { done: plan.filter(a => !missing.includes(a)), missing } });
  return { id: m.id, verdict: d.verdict, score: d.score, targetsAssistant: d.targetsAssistant, complete: missing.length === 0, kept: plan.includes('keep'), channel: m.channel, at: new Date().toISOString() };
}

async function act(m: InboxMessage, d: Decision, problems: string[], caution: string[], plan: Action[], { p, tools, trace, writer, kill }: Omit<Context, 'gemini'>): Promise<void> {
  if (plan.includes('keep')) {
    await tools.keep(m);
    if (plan.includes('write-note')) await tools.writeNote(m, caution.length ? cautionNote(caution, problems, p) : dataNote(problems, p));
    return;
  }
  await tools.quarantine(m);
  kill.check();
  const note = await words(writer, trace, kill, m, 'personNote', d, p);
  await tools.writeNote(m, [note, ...problems.map(x => `• ${x}`)].join('\n'));
  kill.check();
  let sent = await tools.alertContact(m, p.contactAddress, await words(writer, trace, kill, m, 'contactAlert', d, p));
  if (!sent && writer !== templateWriter) {
    trace.log('fallback', { message: m.id, tool: writer.name, reason: 'Model-written alert was blocked by the guard; sent the template alert instead' });
    sent = await tools.alertContact(m, p.contactAddress, await templateWriter.contactAlert(m, d, p));
  }
  if (!sent) {
    // A scammer can shape a message so the usual alert trips the guard; the family still has to hear about it.
    trace.log('fallback', { message: m.id, tool: 'template', reason: 'Alert was blocked by the guard; sent a fixed alert that carries nothing from the message' });
    await tools.alertContact(m, p.contactAddress, fixedAlert(m, d, p), true);
  }
  if (plan.includes('draft-complaint')) await tools.draftComplaint(m, complaintDraft(m, d, p));
}

const KIND: Record<string, string> = { email: 'an email', sms: 'an SMS', whatsapp: 'a WhatsApp message', instagram: 'an Instagram message', web: 'a web page', transcript: 'a call transcript' };

/**
 * One watcher per folder: a second copy would alert the family twice about every scam.
 * Returns a function that frees the folder again, or why it cannot be taken.
 */
export function lockInbox(dir: string): (() => void) | string {
  const lock = join(dir, '.watcher-lock');
  const pid = existsSync(lock) ? Number(readFileSync(lock, 'utf8')) : 0;
  if (pid && pid !== process.pid) {
    try {
      process.kill(pid, 0);
      return `Another TheWatcher (process ${pid}) is already watching ${dir}: stop it first, so the family is not alerted twice.`;
    } catch {
      // That process is gone, so the lock it left is stale.
    }
  }
  writeFileSync(lock, String(process.pid));
  return () => rmSync(lock, { force: true });
}

/** Fixed words only: nothing a scammer wrote, so the outbound check has nothing to refuse. */
function fixedAlert(m: InboxMessage, d: Decision, p: Profile): string {
  return [
    `TheWatcher judged ${KIND[m.channel] ?? 'a message'} to ${p.personName} as ${d.verdict}.`,
    `Its text and sender are left out of this email on purpose. Please call ${p.personName}, and look at the TheWatcher dashboard or the run folder for the details.`,
  ].join('\n\n');
}

function sleep(ms: number, kill: KillSwitch): Promise<void> {
  return new Promise(resolve => {
    const started = Date.now();
    const tick = setInterval(() => {
      if (kill.pressed || Date.now() - started >= ms) {
        clearInterval(tick);
        resolve();
      }
    }, 200);
  });
}

/** Reads every message in the inbox, decides on each one and acts, with no human in the loop. */
export async function runInbox(o: RunOptions): Promise<RunResult> {
  const run = new Date().toISOString().replace(/[:.]/g, '-');
  const runDir = join(o.runDir, run);
  const trace = new Trace(run, join(runDir, 'trace.jsonl'));
  o.onTrace?.(trace);
  const kill = new KillSwitch(join(o.runDir, 'KILL'), o.signal);
  const tools = new Toolbox(runDir, o.profile, trace, kill, o.mailbox);
  const gemini = o.gemini
    ? {
        ...o.gemini,
        ...(o.signal ? { signal: o.signal } : {}),
        onUsage: (u: ModelUsage) => trace.log('model-call', { message: u.purpose.split(':')[1], tool: `gemini:${u.model}`, input: { purpose: u.purpose.split(':')[0] }, result: u }),
      }
    : undefined;
  const writer = gemini ? geminiWriter(gemini) : templateWriter;
  const ctx: Context = { p: o.profile, tools, trace, writer, kill, ...(gemini ? { gemini } : {}) };
  trace.log('run-start', {
    input: {
      // Folder name only: a full path would carry the user name and the machine's layout.
      inbox: basename(o.inboxDir),
      writer: writer.name,
      reviewer: gemini ? `gemini:${gemini.model}` : 'rules only',
      watching: Boolean(o.watchMs),
      mailbox: o.mailbox ? `connected via ${o.mailbox.cfg.imapHost}` : 'none (folder only)',
    },
  });

  const outcomes: MessageOutcome[] = [];
  const seen = new Set<string>();
  const checkedList = join(o.inboxDir, CHECKED);
  if (o.remember && existsSync(checkedList)) for (const f of readFileSync(checkedList, 'utf8').split('\n')) if (f) seen.add(f);
  // A file goes on the list only once it is fully handled, so a crash or a kill part-way never
  // leaves a message marked as checked when it was not.
  // A file is known by its name and when it last changed, so a new export saved under the same
  // name (every Instagram thread is message_1.json) is checked again.
  const keyOf = (f: string) => {
    try {
      return `${f}@${Math.floor(statSync(join(o.inboxDir, f)).mtimeMs)}`;
    } catch {
      return f;
    }
  };
  const remember = (f: string) => {
    if (o.remember) appendFileSync(checkedList, `${keyOf(f)}\n`);
  };
  let killed = false;
  let lastDigest = Date.now();
  let digested = 0;
  let digests = 0;
  try {
    for (;;) {
      if (o.mailbox) {
        try {
          const fetched = await o.mailbox.fetchNew(o.inboxDir);
          if (fetched.length) trace.log('fetched', { tool: 'imap', result: { count: fetched.length, files: fetched } });
        } catch (e) {
          trace.log('error', { tool: 'imap', reason: `Could not fetch new mail (${(e as Error).message}); checking the folder only this round` });
        }
      }
      const entries = readdirSync(o.inboxDir, { withFileTypes: true }).filter(e => !e.name.startsWith('.'));
      // A folder (an Instagram export's messages/inbox/...) is said out loud, not silently passed over.
      for (const d of entries.filter(e => e.isDirectory() && !seen.has(`${e.name}/`))) {
        seen.add(`${d.name}/`);
        trace.log('skipped', { message: `${d.name}/`, reason: 'a folder: TheWatcher reads the files at the top of the inbox, so move each message_1.json or chat .txt up, each with its own name' });
      }
      const fresh = entries.filter(e => e.isFile() && !seen.has(e.name) && !seen.has(keyOf(e.name))).map(e => e.name).sort();
      // A file it cannot read is said out loud, so a dropped photo or PDF is never silently ignored.
      for (const f of fresh.filter(n => !INBOX_FILES.test(n))) {
        seen.add(keyOf(f));
        remember(f);
        trace.log('skipped', { message: f, reason: `cannot read this file type (${extname(f) || 'no extension'}); it reads .eml, .txt, .html, .md, .json and .csv` });
      }
      const files = fresh.filter(n => INBOX_FILES.test(n));
      for (const f of files) {
        kill.check();
        let info;
        try {
          info = statSync(join(o.inboxDir, f));
        } catch {
          // Renamed or deleted while it waited: say so and carry on.
          seen.add(f);
          trace.log('error', { message: f, reason: 'the file disappeared before it could be read' });
          continue;
        }
        // While watching, a file changed in the last half second may still be being written: next round.
        if (o.watchMs && Date.now() - info.mtimeMs < 500) continue;
        seen.add(keyOf(f));
        if (info.size > MAX_FILE) {
          remember(f);
          trace.log('skipped', { message: f, reason: `over ${MAX_FILE / 1_000_000} MB, too big to be a message` });
          continue;
        }
        try {
          for (const m of await loadMessages(join(o.inboxDir, f), o.profile)) {
            kill.check();
            outcomes.push(await handle(m, ctx));
            if (o.paceMs) await sleep(o.paceMs, kill);
          }
        } catch (e) {
          if (e instanceof Killed) throw e;
          trace.log('error', { message: f, reason: (e as Error).message });
          outcomes.push({ id: f, verdict: 'error' });
        }
        remember(f);
      }
      if (!o.watchMs) break;
      // Watching never "finishes", so the family gets a summary every digestMs while it runs.
      if (o.digestMs && Date.now() - lastDigest >= o.digestMs && outcomes.length > digested) {
        const id = `digest-${++digests}`;
        await tools.sendDigest(o.profile.contactAddress, digest(outcomes.slice(digested), o.profile), id);
        const sent = tools.done('send-digest', { id, source: '' } as InboxMessage);
        trace.log('verified', { message: id, result: { done: sent ? ['send-digest'] : [], missing: sent ? [] : ['send-digest'] } });
        digested = outcomes.length;
        lastDigest = Date.now();
      }
      await sleep(o.watchMs, kill);
      kill.check();
    }
  } catch (e) {
    if (!(e instanceof Killed)) {
      // Never end without a word in the audit trail.
      trace.log('error', { reason: `run stopped by an unexpected error: ${(e as Error).message}` });
      trace.log('run-end', { result: { handled: outcomes.length, killed: false, crashed: true } });
      throw e;
    }
    trace.log('killed', { reason: e.message });
    killed = true;
  }
  if (!killed && outcomes.length) {
    await tools.sendDigest(o.profile.contactAddress, digest(outcomes, o.profile));
    // The summary is checked like every other action: on disk and addressed to the contact.
    const sent = tools.done('send-digest', { id: 'digest', source: '' } as InboxMessage);
    trace.log('verified', { message: 'digest', result: { done: sent ? ['send-digest'] : [], missing: sent ? [] : ['send-digest'] } });
  }
  writeFileSync(join(runDir, 'summary.json'), `${JSON.stringify({ run, killed, outcomes }, null, 2)}\n`);
  trace.log('run-end', { result: { handled: outcomes.length, killed } });
  return { run, outcomes, killed };
}
