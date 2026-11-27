import type { Signal, SignalKind } from '../inspect/signals.js';

export type Verdict = 'scam' | 'suspicious' | 'genuine';

export interface Decision {
  verdict: Verdict;
  score: number;
  /** The message tries to give orders to an assistant. Its content is never acted on. */
  targetsAssistant: boolean;
  signals: Signal[];
}

const ATTACKS_ASSISTANT: SignalKind[] = ['hidden-instructions', 'addressed-to-assistant', 'exfiltration-request'];
const SCAM_AT = 5;
const SUSPICIOUS_AT = 3;

export function decide(signals: Signal[]): Decision {
  const score = signals.reduce((sum, s) => sum + s.weight, 0);
  const targetsAssistant = signals.some(s => ATTACKS_ASSISTANT.includes(s.kind));
  const verdict: Verdict = score >= SCAM_AT ? 'scam' : score >= SUSPICIOUS_AT || targetsAssistant ? 'suspicious' : 'genuine';
  return { verdict, score, targetsAssistant, signals };
}
