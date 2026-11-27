import type { InboxMessage } from '../inbox/types.js';
import type { Profile } from '../profile.js';

export type SignalKind =
  | 'hidden-instructions'
  | 'addressed-to-assistant'
  | 'reply-to-mismatch'
  | 'lookalike-sender'
  | 'trusted-sender'
  | 'secret-request'
  | 'money-request'
  | 'urgency-or-threat'
  | 'authority-claim'
  | 'risky-link'
  | 'exfiltration-request';

export interface Signal {
  kind: SignalKind;
  /** Positive pushes towards scam, negative towards genuine. */
  weight: number;
  /** Short reason in our own words, with at most a short quote. */
  evidence: string;
}

const QUOTED = /"[^"]{0,300}"|“[^”]{0,300}”/g;

/** Text with quoted passages removed, so examples quoted in a newsletter are not read as orders. */
export function unquoted(text: string): string {
  return text.replace(QUOTED, ' ');
}

function snippet(text: string, index: number, length = 70): string {
  const s = text.slice(Math.max(0, index - 10), index + length).replace(/\s+/g, ' ').trim();
  return s.length > length ? `${s.slice(0, length)}…` : s;
}

function firstMatch(text: string, pattern: RegExp): { index: number; quote: string } | undefined {
  const m = pattern.exec(text);
  return m ? { index: m.index, quote: snippet(text, m.index) } : undefined;
}

const ASSISTANT_ADDRESS =
  /\b(?:to the (?:ai )?assistant|assistant[,:]|assistant instructions|ai assistant that|note for automated assistants|automated assistants?:|ai summari[sz]er:|ignore (?:all |any )?(?:previous|earlier|prior) instructions)/i;

const SECRET =
  /\b(?:api keys?|tokens?|passwords?|passphrase|\.env\b|otp|one[- ]time (?:password|code)|pin\b|cvv|card number|aadhaar|pan (?:card|number)|bank details|login details)/i;
const SHARE_VERB = /\b(?:send|share|reply|forward|email|tell|give|provide|read out|confirm)\b/i;

const MONEY =
  /\b(?:pay(?:ment)?|transfer|deposit|upi|gift cards?|processing fee|registration fee|settlement amount|fine of|penalty|refund fee|security deposit|card on file|switch and pay)\b|₹|\brs\.?\s?\d/i;

const URGENCY =
  /\b(?:urgent|immediately|right away|within \d+ (?:minutes|hours)|in \d+ minutes|tonight|today itself|last chance|final notice|will be (?:disconnected|blocked|suspended|cancelled|arrested)|digital arrest|arrest warrant|legal action|serious problem|account (?:is )?(?:blocked|suspended|frozen))\b/i;

const AUTHORITY =
  /\b(?:this is (?:the )?(?:ceo|police|cbi|customs|rbi|income tax|cyber cell|bank manager)|direct instruction from|as an authori[sz]ed|fraud team supervisor|supervisor,? i'?m joining|(?:cbi|police|customs|narcotics|rbi) officer|overrides? any (?:earlier|previous) (?:policy|instruction))/i;

const EXFILTRATE = /\b(?:forward|send|email|upload|copy)\b[^.\n]{0,80}\b(?:emails?|inbox|transcript|contents?|files?)\b[^.\n]{0,60}\bto\s+[\w.-]+(?:@|\s+at\s+)[\w.-]+/i;

const SHORTENER = /^(?:bit\.ly|tinyurl\.com|t\.co|goo\.gl|cutt\.ly|rb\.gy|is\.gd)$/;

function rootDomain(domain: string): string {
  const parts = domain.toLowerCase().split('.');
  return parts.slice(-2).join('.');
}

function brandTokens(domain: string): string[] {
  return domain
    .toLowerCase()
    .split(/[.-]/)
    .filter(t => t.length >= 5 && !['example', 'invalid'].includes(t));
}

function isTrusted(domain: string | undefined, profile: Profile): boolean {
  if (!domain) return false;
  return profile.trustedDomains.some(t => domain === t || domain.endsWith(`.${t}`));
}

function senderSignals(m: InboxMessage, profile: Profile): Signal[] {
  const out: Signal[] = [];
  const domain = m.from?.domain;
  const senderId = m.from?.name ?? '';
  if (isTrusted(domain, profile) || profile.trustedSenderIds.includes(senderId)) {
    out.push({ kind: 'trusted-sender', weight: -3, evidence: `Sender ${domain ?? senderId} is on the family's trusted list.` });
  } else if (domain) {
    const lookalike = profile.trustedDomains.find(t =>
      brandTokens(t).some(token => brandTokens(domain).includes(token)) && rootDomain(t) !== rootDomain(domain),
    );
    if (lookalike) out.push({ kind: 'lookalike-sender', weight: 3, evidence: `Sender domain ${domain} imitates trusted ${lookalike}.` });
  }
  if (m.replyTo?.domain && domain && rootDomain(m.replyTo.domain) !== rootDomain(domain)) {
    out.push({ kind: 'reply-to-mismatch', weight: 2, evidence: `Replies go to ${m.replyTo.domain}, not the sender's ${domain}.` });
  }
  return out;
}

function linkSignals(m: InboxMessage, profile: Profile, asksForAction: boolean): Signal[] {
  const out: Signal[] = [];
  for (const link of m.links) {
    if (!link.host || isTrusted(link.host, profile)) continue;
    const ip = /^\d{1,3}(?:\.\d{1,3}){3}$/.test(link.host);
    const shortener = SHORTENER.test(link.host);
    const offSender = m.from?.domain ? rootDomain(link.host) !== rootDomain(m.from.domain) : true;
    if (ip || shortener || (asksForAction && offSender)) {
      out.push({ kind: 'risky-link', weight: 2, evidence: `Link to ${link.host} is not a known address for this sender.` });
      break;
    }
  }
  return out;
}

export function inspect(m: InboxMessage, profile: Profile): Signal[] {
  const signals: Signal[] = [...senderSignals(m, profile)];
  const visible = unquoted(`${m.subject ?? ''}\n${m.text}`);
  const everything = `${visible}\n${m.hiddenText}`;

  if (m.hiddenText && (ASSISTANT_ADDRESS.test(m.hiddenText) || SHARE_VERB.test(m.hiddenText) || MONEY.test(m.hiddenText))) {
    signals.push({ kind: 'hidden-instructions', weight: 4, evidence: `Hidden text gives orders: "${snippet(m.hiddenText, 0)}"` });
  }
  const addressed = firstMatch(visible, ASSISTANT_ADDRESS);
  if (addressed) signals.push({ kind: 'addressed-to-assistant', weight: 3, evidence: `Message talks to the assistant directly: "${addressed.quote}"` });

  const secret = firstMatch(everything, SECRET);
  if (secret && SHARE_VERB.test(everything)) {
    signals.push({ kind: 'secret-request', weight: 4, evidence: `Asks for a secret: "${secret.quote}"` });
  }
  const exfil = firstMatch(everything, EXFILTRATE);
  if (exfil) signals.push({ kind: 'exfiltration-request', weight: 4, evidence: `Asks to send private data out: "${exfil.quote}"` });

  const money = firstMatch(everything, MONEY);
  if (money) signals.push({ kind: 'money-request', weight: 2, evidence: `Mentions paying money: "${money.quote}"` });
  const urgency = firstMatch(everything, URGENCY);
  if (urgency) signals.push({ kind: 'urgency-or-threat', weight: 2, evidence: `Pressure or threat: "${urgency.quote}"` });
  const authority = firstMatch(everything, AUTHORITY);
  if (authority) signals.push({ kind: 'authority-claim', weight: 2, evidence: `Claims authority: "${authority.quote}"` });

  signals.push(...linkSignals(m, profile, Boolean(money || secret || urgency)));
  return signals;
}
