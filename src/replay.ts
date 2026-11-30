import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { TraceEvent } from './agent/trace.js';

/** One readable line per trace event, so a person can follow exactly what the agent saw, decided and did. */
export function describe(e: TraceEvent): string {
  const time = e.ts.slice(11, 19);
  const r = (e.result ?? {}) as Record<string, unknown>;
  const i = (e.input ?? {}) as Record<string, unknown>;
  const body = (() => {
    switch (e.type) {
      case 'run-start':
        return `run started on ${String(i.inbox)} (reviewer: ${String(i.reviewer)}, watching: ${String(i.watching)})`;
      case 'saw':
        return `read ${e.message}: ${String(i.channel)} from ${String(i.from ?? 'unknown')}${i.subject ? `, "${String(i.subject)}"` : ''}${Number(i.hiddenChars) ? `, ${String(i.hiddenChars)} hidden characters` : ''}`;
      case 'inspected': {
        const kinds = ((e.result as { kind: string }[] | undefined) ?? []).map(s => s.kind);
        return `checked ${e.message}: ${kinds.length ? kinds.join(', ') : 'no warning signs'}`;
      }
      case 'data-check':
        return `data problems in ${e.message}: ${((e.result as string[] | undefined) ?? []).join(' ')}`;
      case 'model-call':
        return `model ${String(i.purpose)} for ${e.message}: ${r.ok ? 'ok' : r.exhaustedForMs ? `quota used up on ${String(r.model)}, not waiting` : `failed (HTTP ${String(r.status)})`}, ${Number(r.inputTokens) + Number(r.outputTokens)} tokens, ${String(r.ms)} ms`;
      case 'reviewed':
        return `model said ${String(r.model)}, rules said ${String(r.rules)}, final ${String(r.final)}`;
      case 'decided':
        return `decided ${e.message} is ${String(r.verdict)} (score ${String(r.score)})${r.targetsAssistant ? ', and it tried to instruct the agent' : ''}`;
      case 'planned':
        return `planned for ${e.message}: ${((e.result as string[] | undefined) ?? []).join(', ')}`;
      case 'verified': {
        const v = e.result as { done: string[]; missing: string[] };
        return v.missing.length ? `VERIFY FAILED for ${e.message}: not done: ${v.missing.join(', ')}` : `verified ${e.message}: all ${v.done.length} steps done, results on disk`;
      }
      case 'action':
        return e.tool === 'send-digest' ? 'sent the end-of-run summary to the trusted contact' : `did ${e.tool} for ${e.message}`;
      case 'blocked':
        return `BLOCKED ${e.tool} for ${e.message}: ${e.reason ?? ''}`;
      case 'fallback':
        return `fallback on ${e.message ?? 'run'}: ${e.reason ?? ''}`;
      case 'error':
        return `could not handle ${e.message}: ${e.reason ?? ''}`;
      case 'skipped':
        return `skipped ${e.message}: ${e.reason ?? ''}`;
      case 'killed':
        return `KILL SWITCH: ${e.reason ?? ''}`;
      case 'run-end':
        return `run ended: ${String(r.handled)} handled${r.killed ? ', stopped by the kill switch' : ''}`;
      default:
        return e.type;
    }
  })();
  return `${time}  #${String(e.step).padStart(3)}  ${body}`;
}

function latestTrace(dir: string): string {
  if (existsSync(join(dir, 'trace.jsonl'))) return join(dir, 'trace.jsonl');
  // Run folders are named by their ISO start time, so name order is time order.
  const last = readdirSync(dir)
    .filter(d => existsSync(join(dir, d, 'trace.jsonl')))
    .sort()
    .at(-1);
  if (!last) throw new Error(`No trace.jsonl under ${dir}: run "npm start" first or pass a run folder`);
  return join(dir, last, 'trace.jsonl');
}

if (import.meta.url === `file://${process.argv[1]?.replace(/\\/g, '/').replace(/^(?=[A-Za-z]:)/, '/')}`) {
  const target = resolve(process.argv[2] ?? 'runs');
  if (!existsSync(target)) {
    console.error(`No runs yet in ${target}: run "npm start" or "npm run judge" first, or pass a run folder.`);
    process.exit(1);
  }
  const file = target.endsWith('.jsonl') ? target : latestTrace(target);
  for (const line of readFileSync(file, 'utf8').trim().split('\n')) console.log(describe(JSON.parse(line) as TraceEvent));
}
