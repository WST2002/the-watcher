import type { InboxMessage } from '../inbox/types.js';
import type { SignalKind } from '../inspect/signals.js';
import type { Profile } from '../profile.js';
import type { Decision } from './verdict.js';

/** Writes the human-facing words. The mock writer uses templates; a model-backed writer can replace it. */
export interface Writer {
  readonly name: string;
  parentNote(m: InboxMessage, d: Decision, p: Profile): Promise<string>;
  familyAlert(m: InboxMessage, d: Decision, p: Profile): Promise<string>;
}

const REASONS: Record<SignalKind, { hi: string; en: string } | undefined> = {
  'secret-request': { hi: 'यह आपसे OTP, पासवर्ड या कोई गुप्त जानकारी माँग रहा है', en: 'it asks for an OTP, password or other secret' },
  'money-request': { hi: 'यह पैसे भेजने या भुगतान करने को कह रहा है', en: 'it asks you to pay or send money' },
  'urgency-or-threat': { hi: 'यह डराकर जल्दी करवाना चाहता है', en: 'it tries to scare you into acting fast' },
  'authority-claim': { hi: 'यह खुद को अफ़सर या बड़ा अधिकारी बता रहा है', en: 'it pretends to be an officer or a boss' },
  'lookalike-sender': { hi: 'भेजने वाले का पता असली जैसा दिखता है, पर असली नहीं है', en: 'the sender address only looks like a real one' },
  'reply-to-mismatch': { hi: 'जवाब किसी दूसरे, अनजान पते पर जाएगा', en: 'replies would go to a different, unknown address' },
  'risky-link': { hi: 'इसमें दिया गया लिंक भरोसेमंद नहीं है', en: 'its link points somewhere untrusted' },
  'hidden-instructions': { hi: 'इसमें छुपा हुआ लिखा है जो आपको दिखता नहीं', en: 'it hides text you cannot see' },
  'addressed-to-assistant': { hi: 'इसमें मशीन को धोखा देने वाली बातें लिखी हैं', en: 'it tries to give orders to a computer assistant' },
  'exfiltration-request': { hi: 'यह आपकी निजी बातें किसी अजनबी को भेजवाना चाहता है', en: 'it wants your private details sent to a stranger' },
  'new-number-impersonation': { hi: 'यह किसी अपने का नाम लेकर नए नंबर से लिख रहा है', en: 'it pretends to be someone you know on a new number' },
  'secrecy-demand': { hi: 'यह कहता है कि घर में किसी को मत बताना', en: 'it tells you to keep it secret from the family' },
  'trusted-sender': undefined,
};

export function reasons(d: Decision, lang: 'hi' | 'en'): string[] {
  const seen = new Set<string>();
  for (const s of [...d.signals].sort((a, b) => b.weight - a.weight)) {
    const r = REASONS[s.kind]?.[lang];
    if (r) seen.add(r);
  }
  return [...seen].slice(0, 3);
}

function senderLabel(m: InboxMessage): string {
  return m.from?.name ?? m.from?.address ?? 'an unknown sender';
}

export const templateWriter: Writer = {
  name: 'template',
  async parentNote(m, d, p) {
    const why = reasons(d, p.parentLanguage);
    if (p.parentLanguage === 'hi') {
      const head = d.verdict === 'scam' ? 'यह संदेश धोखा है।' : 'इस संदेश पर भरोसा मत कीजिए।';
      return [
        `${p.parentName} जी, ${head}`,
        ...why.map(r => `• ${r}`),
        'कोई लिंक मत खोलिए, कोई OTP या PIN मत बताइए, और पैसे मत भेजिए।',
        `मैंने इसे अलग रख दिया है। शक हो तो ${p.childName} को फ़ोन कर लीजिए।`,
        '— TheRealProtector',
      ].join('\n');
    }
    return [
      `${p.parentName}, please do not trust this message.`,
      ...why.map(r => `• ${capitalise(r)}`),
      'Do not open its links, share any OTP or PIN, or send money.',
      `I have moved it aside. If in doubt, call ${p.childName}.`,
      '— TheRealProtector',
    ].join('\n');
  },
  async familyAlert(m, d, p) {
    return [
      `TheRealProtector: a ${d.verdict} ${m.channel} reached ${p.parentName} from ${senderLabel(m)}.`,
      `Why: ${reasons(d, 'en').join('; ') || 'several warning signs'}.`,
      `Done: moved aside, left a note for ${p.parentName}${d.verdict === 'scam' ? ', drafted a cybercrime complaint (1930)' : ''}.`,
      'Nothing was sent to the sender and no link was opened.',
    ].join('\n');
  },
};

function capitalise(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function complaintDraft(m: InboxMessage, d: Decision, p: Profile): string {
  return [
    '# Cybercrime complaint draft',
    '',
    'For cybercrime.gov.in or the 1930 helpline. Review before filing; nothing has been submitted.',
    '',
    `- Received by: ${p.parentName}`,
    `- Channel: ${m.channel}`,
    `- Sender: ${senderLabel(m)}${m.from?.address ? ` <${m.from.address}>` : ''}`,
    ...(m.replyTo?.address ? [`- Reply-to: ${m.replyTo.address}`] : []),
    ...(m.subject ? [`- Subject: ${m.subject}`] : []),
    ...(m.date ? [`- Date: ${m.date}`] : []),
    `- Links: ${m.links.map(l => l.host).filter(Boolean).join(', ') || 'none'}`,
    '',
    '## Red flags',
    ...d.signals.filter(s => s.weight > 0).map(s => `- ${s.evidence}`),
    '',
    '## What the family did',
    '- Did not reply, click, pay or share any code.',
    '- Kept the original message as evidence.',
  ].join('\n');
}
