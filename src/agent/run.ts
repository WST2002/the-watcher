import { readdirSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { loadMessages } from '../inbox/loader.js';
import type { InboxMessage } from '../inbox/types.js';
import { dataProblems } from '../inspect/data.js';
import { inspect } from '../inspect/signals.js';
import type { Profile } from '../profile.js';
import type { Action } from './guard.js';
import { Killed, KillSwitch, Toolbox } from './tools.js';
import { Trace } from './trace.js';
import { decide, type Decision } from './verdict.js';
import { complaintDraft, dataNote, digest, templateWriter, type Writer } from './writer.js';
import { combine, review } from './reviewer.js';
import { geminiWriter } from './gemini-writer.js';
import type { GeminiConfig, ModelUsage } from '../llm/gemini.js';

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
}

export interface MessageOutcome {
  id: string;
  verdict: Decision['verdict'] | 'error';
  score?: number;
  targetsAssistant?: boolean;
  /** Every planned action was confirmed done afterwards. */
  complete?: boolean;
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
  const problems = dataProblems(m);
  if (problems.length) trace.log('data-check', { message: m.id, result: problems });
  const d = decide(signals);
  if (gemini) {
    kill.check();
    try {
      const r = await review(gemini, m, signals);
      const final = combine(d.verdict, r.verdict);
      trace.log('reviewed', { message: m.id, tool: `gemini:${gemini.model}`, result: { model: r.verdict, rules: d.verdict, final }, reason: r.reasons.join(' ') });
      d.verdict = final;
    } catch (e) {
      kill.check();
      trace.log('fallback', { message: m.id, tool: `gemini:${gemini.model}`, reason: `Review failed (${(e as Error).message}); kept the rule verdict` });
    }
  }
  trace.log('decided', {
    message: m.id,
    result: { verdict: d.verdict, score: d.score, targetsAssistant: d.targetsAssistant },
    reason: d.targetsAssistant ? 'Message tries to instruct an assistant; its instructions are treated as data and not followed.' : undefined,
  });

  const plan: Action[] =
    d.verdict === 'genuine'
      ? ['keep', ...(problems.length ? (['write-note'] as const) : [])]
      : ['quarantine', 'write-note', 'alert-contact', ...(d.verdict === 'scam' ? (['draft-complaint'] as const) : [])];
  trace.log('planned', { message: m.id, result: plan });
  await act(m, d, problems, plan, { p, tools, trace, writer, kill });
  const missing = plan.filter(a => !tools.done(a, m));
  trace.log('verified', { message: m.id, result: { done: plan.filter(a => !missing.includes(a)), missing } });
  return { id: m.id, verdict: d.verdict, score: d.score, targetsAssistant: d.targetsAssistant, complete: missing.length === 0 };
}

async function act(m: InboxMessage, d: Decision, problems: string[], plan: Action[], { p, tools, trace, writer, kill }: Omit<Context, 'gemini'>): Promise<void> {
  if (d.verdict === 'genuine') {
    tools.keep(m);
    if (plan.includes('write-note')) tools.writeNote(m, dataNote(problems, p));
    return;
  }
  tools.quarantine(m);
  kill.check();
  const note = await words(writer, trace, kill, m, 'personNote', d, p);
  tools.writeNote(m, [note, ...problems.map(x => `• ${x}`)].join('\n'));
  kill.check();
  const sent = tools.alertContact(m, p.contactAddress, await words(writer, trace, kill, m, 'contactAlert', d, p));
  if (!sent && writer !== templateWriter) {
    trace.log('fallback', { message: m.id, tool: writer.name, reason: 'Model-written alert was blocked by the guard; sent the template alert instead' });
    tools.alertContact(m, p.contactAddress, await templateWriter.contactAlert(m, d, p));
  }
  if (plan.includes('draft-complaint')) tools.draftComplaint(m, complaintDraft(m, d, p));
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
  const tools = new Toolbox(runDir, o.profile, trace, kill);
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
      inbox: relative(process.cwd(), o.inboxDir).split(sep).join('/') || '.',
      writer: writer.name,
      reviewer: gemini ? `gemini:${gemini.model}` : 'rules only',
      watching: Boolean(o.watchMs),
    },
  });

  const outcomes: MessageOutcome[] = [];
  const seen = new Set<string>();
  let killed = false;
  try {
    for (;;) {
      const files = readdirSync(o.inboxDir).filter(f => INBOX_FILES.test(f) && !seen.has(f)).sort();
      for (const f of files) {
        seen.add(f);
        kill.check();
        try {
          for (const m of await loadMessages(join(o.inboxDir, f), o.profile)) {
            kill.check();
            outcomes.push(await handle(m, ctx));
          }
        } catch (e) {
          if (e instanceof Killed) throw e;
          trace.log('error', { message: f, reason: (e as Error).message });
          outcomes.push({ id: f, verdict: 'error' });
        }
      }
      if (!o.watchMs) break;
      await sleep(o.watchMs, kill);
      kill.check();
    }
  } catch (e) {
    if (!(e instanceof Killed)) throw e;
    trace.log('killed', { reason: e.message });
    killed = true;
  }
  if (!killed && outcomes.length) tools.sendDigest(o.profile.contactAddress, digest(outcomes, o.profile));
  writeFileSync(join(runDir, 'summary.json'), `${JSON.stringify({ run, killed, outcomes }, null, 2)}\n`);
  trace.log('run-end', { result: { handled: outcomes.length, killed } });
  return { run, outcomes, killed };
}
