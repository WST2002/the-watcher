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

const INBOX_FILES = /\.(eml|txt|html?|md|json|csv)$/i;

export interface RunOptions {
  inboxDir: string;
  runDir: string;
  profile: Profile;
  writer?: Writer;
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

async function words(writer: Writer, trace: Trace, m: InboxMessage, kind: 'parentNote' | 'familyAlert', d: Decision, p: Profile): Promise<string> {
  try {
    return await writer[kind](m, d, p);
  } catch (e) {
    trace.log('fallback', { message: m.id, tool: writer.name, reason: `${kind} failed (${(e as Error).message}); used templates` });
    return templateWriter[kind](m, d, p);
  }
}

async function handle(m: InboxMessage, p: Profile, tools: Toolbox, trace: Trace, writer: Writer, kill: KillSwitch): Promise<MessageOutcome> {
  trace.log('saw', {
    message: m.id,
    input: { channel: m.channel, from: m.from?.address ?? m.from?.name, subject: m.subject, links: m.links.map(l => l.host), hiddenChars: m.hiddenText.length },
  });
  const signals = inspect(m, p);
  trace.log('inspected', { message: m.id, result: signals });
  const d = decide(signals);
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
  tools.writeParentNote(m, await words(writer, trace, m, 'parentNote', d, p));
  kill.check();
  tools.alertFamily(m, p.childAlertAddress, await words(writer, trace, m, 'familyAlert', d, p));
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
  const writer = o.writer ?? templateWriter;
  const files = readdirSync(o.inboxDir).filter(f => INBOX_FILES.test(f)).sort();
  trace.log('run-start', { input: { inbox: o.inboxDir, messages: files.length, writer: writer.name } });

  const outcomes: MessageOutcome[] = [];
  let killed = false;
  for (const f of files) {
    try {
      kill.check();
      const m = await loadMessage(join(o.inboxDir, f));
      outcomes.push(await handle(m, o.profile, tools, trace, writer, kill));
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
