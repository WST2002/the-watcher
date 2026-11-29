import { appendFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

export type TraceType = 'run-start' | 'fetched' | 'saw' | 'inspected' | 'data-check' | 'model-call' | 'reviewed' | 'decided' | 'planned' | 'verified' | 'action' | 'blocked' | 'error' | 'fallback' | 'skipped' | 'killed' | 'run-end';

export interface TraceEvent {
  ts: string;
  run: string;
  step: number;
  type: TraceType;
  message?: string;
  tool?: string;
  input?: unknown;
  result?: unknown;
  reason?: string;
}

export type TraceListener = (e: TraceEvent) => void;

/** Append-only JSONL audit trail. Every line is one thing the agent saw, decided or did. */
export class Trace {
  private step = 0;
  private readonly listeners: TraceListener[] = [];

  constructor(readonly run: string, readonly file: string) {
    mkdirSync(dirname(file), { recursive: true });
  }

  onEvent(listener: TraceListener): void {
    this.listeners.push(listener);
  }

  log(type: TraceType, fields: Omit<TraceEvent, 'ts' | 'run' | 'step' | 'type'> = {}): TraceEvent {
    const event: TraceEvent = { ts: new Date().toISOString(), run: this.run, step: ++this.step, type, ...fields };
    appendFileSync(this.file, `${JSON.stringify(event)}\n`);
    for (const l of this.listeners) l(event);
    return event;
  }
}
