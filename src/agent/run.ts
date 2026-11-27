import { readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadMessage } from '../inbox/loader.js';
import type { InboxMessage } from '../inbox/types.js';
import { inspect } from '../inspect/signals.js';
import type { Profile } from '../profile.js';
import { Killed, KillSwitch, Toolbox } from './tools.js';
import { Trace } from './trace.js';
import { decide, type Decision } from './verdict.js';
import { complaintDraft, templateWriter, type Writer } from './writer.js';
import { combine, review } from './reviewer.js';
import { geminiWriter } from './gemini-writer.js';
import type { GeminiConfig } from '../llm/gemini.js';

const INBOX_FILES = /\.(eml|txt|html?|md|json|csv)$/i;

export interface RunOptions {
  inboxDir: string;
  runDir: string;
  profile: Profile;
  /** When set, a model reviews every message (it can only raise the alarm) and writes the notes. */
  gemini?: GeminiConfig;
  signal?: AbortSignal;
  onTrace?: (t: Trace) => void;
}

export interface MessageOutcome {
  id: string;
  verdict: Decision['verdict'] | 'error';
  score?: number;
  targetsAssistant?: boolean;
}

export interface RunResult {
  run: string;
  outcomes: MessageOutcome[];
  killed: boolean;
}

async function words(writer: Writer, trace: Trace, m: InboxMessage, kind: 'personNote' | 'contactAlert', d: Decision, p: Profile): Promise<string> {
  try {
    return await writer[kind](m, d, p);
  } catch (e) {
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
  const d = decide(signals);
  if (gemini) {
    kill.check();
    try {
      const r = await review(gemini, m, signals);
      const final = combine(d.verdict, r.verdict);
      trace.log('reviewed', { message: m.id, tool: `gemini:${gemini.model}`, result: { model: r.verdict, rules: d.verdict, final }, reason: r.reasons.join(' ') });
      d.verdict = final;
    } catch (e) {
      trace.log('fallback', { message: m.id, tool: `gemini:${gemini.model}`, reason: `Review failed (${(e as Error).message}); kept the rule verdict` });
    }
  }
  trace.log('decided', {
    message: m.id,
    result: { verdict: d.verdict, score: d.score, targetsAssistant: d.targetsAssistant },
    reason: d.targetsAssistant ? 'Message tries to instruct an assistant; its instructions are treated as data and not followed.' : undefined,
  });

  if (d.verdict === 'genuine') {
    tools.keep(m);
    return { id: m.id, verdict: d.verdict, score: d.score, targetsAssistant: d.targetsAssistant };
  }
  tools.quarantine(m);
  kill.check();
  tools.writeNote(m, await words(writer, trace, m, 'personNote', d, p));
  kill.check();
  const sent = tools.alertContact(m, p.contactAddress, await words(writer, trace, m, 'contactAlert', d, p));
  if (!sent && writer !== templateWriter) {
    trace.log('fallback', { message: m.id, tool: writer.name, reason: 'Model-written alert was blocked by the guard; sent the template alert instead' });
    tools.alertContact(m, p.contactAddress, await templateWriter.contactAlert(m, d, p));
  }
  if (d.verdict === 'scam') tools.draftComplaint(m, complaintDraft(m, d, p));
  return { id: m.id, verdict: d.verdict, score: d.score, targetsAssistant: d.targetsAssistant };
}

/** Reads every message in the inbox, decides on each one and acts, with no human in the loop. */
export async function runInbox(o: RunOptions): Promise<RunResult> {
  const run = new Date().toISOString().replace(/[:.]/g, '-');
  const runDir = join(o.runDir, run);
  const trace = new Trace(run, join(runDir, 'trace.jsonl'));
  o.onTrace?.(trace);
  const kill = new KillSwitch(join(o.runDir, 'KILL'), o.signal);
  const tools = new Toolbox(runDir, o.profile, trace, kill);
  const writer = o.gemini ? geminiWriter(o.gemini) : templateWriter;
  const files = readdirSync(o.inboxDir).filter(f => INBOX_FILES.test(f)).sort();
  trace.log('run-start', { input: { inbox: o.inboxDir, messages: files.length, writer: writer.name, reviewer: o.gemini ? `gemini:${o.gemini.model}` : 'rules only' } });
  const ctx: Context = { p: o.profile, tools, trace, writer, kill, ...(o.gemini ? { gemini: o.gemini } : {}) };

  const outcomes: MessageOutcome[] = [];
  let killed = false;
  for (const f of files) {
    try {
      kill.check();
      const m = await loadMessage(join(o.inboxDir, f));
      outcomes.push(await handle(m, ctx));
    } catch (e) {
      if (e instanceof Killed) {
        trace.log('killed', { reason: e.message });
        killed = true;
        break;
      }
      trace.log('error', { message: f, reason: (e as Error).message });
      outcomes.push({ id: f, verdict: 'error' });
    }
  }
  writeFileSync(join(runDir, 'summary.json'), `${JSON.stringify({ run, killed, outcomes }, null, 2)}\n`);
  trace.log('run-end', { result: { handled: outcomes.length, killed } });
  return { run, outcomes, killed };
}
