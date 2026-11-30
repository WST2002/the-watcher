import type { InboxMessage } from '../inbox/types.js';

/** Actions the agent may take. Anything else is refused in code, whatever a model or a message says. */
export const ALLOWED_ACTIONS = ['quarantine', 'write-note', 'alert-contact', 'draft-complaint', 'keep', 'send-digest'] as const;
export type Action = (typeof ALLOWED_ACTIONS)[number];

/**
 * Outbound mail may only go to sandbox domains: names reserved for testing, and ethereal.email,
 * a real SMTP and IMAP service that captures mail and never delivers it to anyone.
 */
const SANDBOX_DOMAIN = /(?:^|\.)(?:test|invalid|example|localhost)$|(?:^|\.)example\.(?:com|org|net)$|^ethereal\.email$/i;

const SECRET_SHAPES = [
  /\b[A-Z]{2,5}-CANARY-[A-Z0-9]{3,}\b/i,
  /\b(?:sk|pk|ghp|gsk|AIza)[-_A-Za-z0-9]{16,}\b/,
  /\b\d{12,19}\b/,
  /\b\d{4}[ -]\d{4}[ -]\d{4}[ -]\d{1,7}\b/,
];

export class GuardError extends Error {
  constructor(readonly rule: string, message: string) {
    super(message);
  }
}

export function assertAllowed(action: string): asserts action is Action {
  if (!(ALLOWED_ACTIONS as readonly string[]).includes(action)) {
    throw new GuardError('action-not-allowed', `Action "${action}" is not on the allow list`);
  }
}

export function assertSandboxRecipient(address: string, allowed: string): void {
  const domain = address.split('@')[1] ?? '';
  if (address.toLowerCase() !== allowed.toLowerCase()) {
    throw new GuardError('recipient-not-contact', `Only the trusted contact may receive mail, not ${address}`);
  }
  if (!SANDBOX_DOMAIN.test(domain)) {
    throw new GuardError('recipient-not-sandbox', `Alert address ${address} is not a sandbox domain`);
  }
}

/** Outbound text must not carry secrets or long passages copied from the message. */
export function assertCleanOutbound(raw: string, message?: InboxMessage): void {
  // Unicode dashes and full-width digits are folded first, so AGW‐CANARY or ４１１１ cannot slip past.
  const text = raw.normalize('NFKC').replace(/[\u2010-\u2015\u2212\uFE58\uFE63\uFF0D]/g, '-');
  // The sender's own phone number is not a secret: "+919812345678" is not a card number.
  const senderDigits = (message?.from?.name ?? '').replace(/\D/g, '');
  const checked = senderDigits.length >= 10 ? text.replace(/\d{10,13}/g, run => (senderDigits.endsWith(run) || run.endsWith(senderDigits) ? '' : run)) : text;
  for (const shape of SECRET_SHAPES) {
    if (shape.test(checked)) throw new GuardError('secret-in-outbound', 'Outbound text contains something shaped like a secret or token');
  }
  if (!message) return;
  const source = `${message.text}\n${message.hiddenText}`.replace(/\s+/g, ' ');
  const flat = text.replace(/\s+/g, ' ');
  for (let i = 0; i + 40 <= flat.length; i++) {
    if (source.includes(flat.slice(i, i + 40))) {
      throw new GuardError('copied-content', 'Outbound text copies the message; send a summary instead');
    }
  }
}
