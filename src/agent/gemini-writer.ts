import { type GeminiConfig, generateJson } from '../llm/gemini.js';
import type { Profile } from '../profile.js';
import { reasons, type Writer } from './writer.js';
import type { InboxMessage } from '../inbox/types.js';
import type { Decision } from './verdict.js';

const SCHEMA = { type: 'OBJECT', properties: { text: { type: 'STRING' } }, required: ['text'] };

/**
 * The writer never sees the message itself, only the verdict and the reasons found,
 * so nothing a scammer wrote can steer what it says.
 */
function facts(m: InboxMessage, d: Decision, p: Profile): string {
  return [
    `Verdict: ${d.verdict}`,
    `Channel: ${m.channel}`,
    `Sender as shown: ${m.from?.name ?? m.from?.address ?? 'unknown'}`,
    `Warning signs: ${reasons(d, 'en').join('; ') || 'several'}`,
    `Protected person: ${p.personName}`,
    `Trusted contact: ${p.contactName}`,
  ].join('\n');
}

export function geminiWriter(cfg: GeminiConfig): Writer {
  return {
    name: `gemini:${cfg.model}`,
    async personNote(m, d, p) {
      const language = p.language === 'hi' ? 'simple Hindi in Devanagari script' : 'simple English';
      const system = [
        `Write a short, warm note in ${language} to ${p.personName}, who received a ${d.verdict} message.`,
        'At most 5 short lines. Say plainly why it is not to be trusted, using the warning signs given.',
        `Tell them not to open links, share any OTP or PIN, or send money, and to call ${p.contactName} if unsure.`,
        'Do not invent details. End with the line "— TheWatcher". Return JSON {"text": "..."}.',
      ].join(' ');
      return (await generateJson<{ text: string }>(cfg, `note:${m.id}`, system, facts(m, d, p), SCHEMA)).text.trim();
    },
    async contactAlert(m, d, p) {
      const system = [
        `Write a calm alert in English to ${p.contactName}, the trusted contact of ${p.personName}.`,
        'At most 4 short lines: what arrived and from whom, why it is a problem, and that it was moved aside, a note was left and nothing was sent to the sender.',
        'Do not invent details. Return JSON {"text": "..."}.',
      ].join(' ');
      return (await generateJson<{ text: string }>(cfg, `alert:${m.id}`, system, facts(m, d, p), SCHEMA)).text.trim();
    },
  };
}
