import type { InboxMessage } from '../inbox/types.js';
import { type GeminiConfig, generateJson } from '../llm/gemini.js';
import type { Profile } from '../profile.js';
import type { Decision } from './verdict.js';
import { firmTips, reasons, safeSender, type Writer } from './writer.js';

interface Words {
  note: string;
  alert: string;
}

const SCHEMA = {
  type: 'OBJECT',
  properties: { note: { type: 'STRING' }, alert: { type: 'STRING' } },
  required: ['note', 'alert'],
};

/**
 * The writer never sees the message itself, only the verdict and the reasons found. The one
 * thing a scammer wrote that reaches it is the sender's name, cut to 80 characters.
 */
function facts(m: InboxMessage, d: Decision, p: Profile): string {
  return [
    `Verdict: ${d.verdict}`,
    `Channel: ${m.channel}`,
    `Sender as shown: ${safeSender(m)}`,
    `Warning signs: ${reasons(d, 'en').join('; ') || 'several'}`,
    `Protected person: ${p.personName}`,
    `Trusted contact: ${p.contactName}`,
  ].join('\n');
}

/** What happened to the message, said the same way the template alert says it. */
function outcome(m: InboxMessage, d: Decision, p: Profile): string {
  if (d.verdict === 'genuine') return 'kept';
  return m.channel === 'email' ? 'moved out of the inbox' : `flagged (a ${m.channel} message stays on ${p.personName}'s phone, so it is not hidden there)`;
}

export function system(m: InboxMessage, d: Decision, p: Profile): string {
  const language = p.language === 'hi' ? 'simple Hindi in Devanagari script' : 'simple English';
  return [
    'Return JSON with two fields.',
    `"note": a short, warm note in ${language} to ${p.personName}, who received a ${d.verdict} message.`,
    'At most 5 short lines. Say plainly why it is not to be trusted, using only the warning signs given; never name something it did not ask for.',
    p.language === 'hi' ? 'Write the whole note in Hindi, with no English sentences.' : '',
    `Tell them not to open links, share any OTP or PIN, or send money, and, if unsure, to call ${p.contactName} on the number already saved (never a number from the message). End with the line "${p.language === 'hi' ? '— आपका रखवाला, TheWatcher' : '— TheWatcher'}".`,
    'If it pretends to be family on a new number or tells an accident story, tell them not to panic and to call that person themselves on the number they already have. If it promises a prize, say that a real prize never asks for money first.',
    `"alert": a calm alert in English to ${p.contactName}, the trusted contact of ${p.personName}.`,
    `At most 4 short lines: what arrived and from whom, the warning signs it showed, and that it was ${outcome(m, d, p)}, a note for ${p.personName} is on the TheWatcher dashboard, and nothing was sent to the sender.`,
    'Do not invent details.',
  ].filter(Boolean).join(' ');
}

/** Puts the fixed advice just above the sign-off, or at the end if the model left the sign-off out. */
export function withFirmTips(note: string, tips: string[], p: Profile): string {
  if (!tips.length) return note;
  const sign = p.language === 'hi' ? '— आपका रखवाला, TheWatcher' : '— TheWatcher';
  const at = note.lastIndexOf(sign);
  return at < 0 ? `${note}\n${tips.join('\n')}` : `${note.slice(0, at).trimEnd()}\n${tips.join('\n')}\n${sign}`;
}

/** One model call per message writes both the note and the alert. */
export function geminiWriter(cfg: GeminiConfig): Writer {
  const written = new Map<string, Promise<Words>>();
  const words = (m: InboxMessage, d: Decision, p: Profile): Promise<Words> => {
    let w = written.get(m.id);
    if (!w) {
      w = generateJson<Words>(cfg, `words:${m.id}`, system(m, d, p), facts(m, d, p), SCHEMA);
      written.set(m.id, w);
      w.catch(() => written.delete(m.id));
    }
    return w;
  };
  return {
    name: `gemini:${cfg.model}`,
    async personNote(m, d, p) {
      return withFirmTips((await words(m, d, p)).note.trim(), firmTips(d, p.language, m.text), p);
    },
    async contactAlert(m, d, p) {
      return (await words(m, d, p)).alert.trim();
    },
  };
}
