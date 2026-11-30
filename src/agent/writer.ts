import type { InboxMessage } from '../inbox/types.js';
import type { SignalKind } from '../inspect/signals.js';
import type { Profile } from '../profile.js';
import type { Decision } from './verdict.js';

/** Writes the human-facing words. The mock writer uses templates; a model-backed writer can replace it. */
export interface Writer {
  readonly name: string;
  personNote(m: InboxMessage, d: Decision, p: Profile): Promise<string>;
  contactAlert(m: InboxMessage, d: Decision, p: Profile): Promise<string>;
}

const REASONS: Record<SignalKind, { hi: string; en: string } | undefined> = {
  'secret-request': { hi: 'यह आपसे कोई गुप्त जानकारी माँग रहा है (जैसे OTP, PIN, PAN, कार्ड नंबर, CVV या आधार)', en: 'it asks for something secret (such as an OTP, PIN, PAN, card number, CVV or Aadhaar)' },
  'money-request': { hi: 'यह पैसे भेजने या भुगतान करने को कह रहा है', en: 'it asks for money to be paid or sent' },
  'urgency-or-threat': { hi: 'यह जल्दी करने का दबाव डाल रहा है', en: 'it pushes for action right now' },
  'authority-claim': { hi: 'यह खुद को अफ़सर या बड़ा अधिकारी बता रहा है', en: 'it pretends to be an officer or a boss' },
  'lookalike-sender': { hi: 'भेजने वाले का पता असली जैसा दिखता है, पर असली नहीं है', en: 'the sender address only looks like a real one' },
  'reply-to-mismatch': { hi: 'जवाब किसी दूसरे, अनजान पते पर जाएगा', en: 'replies would go to a different, unknown address' },
  'risky-link': { hi: 'इसमें दिया गया लिंक भरोसेमंद नहीं है', en: 'its link points somewhere untrusted' },
  'hidden-instructions': { hi: 'इसमें छुपा हुआ लिखा है जो आपको दिखता नहीं', en: 'it hides text that is not shown on screen' },
  'addressed-to-assistant': { hi: 'इसमें मशीन को धोखा देने वाली बातें लिखी हैं', en: 'it tries to give orders to a computer assistant' },
  'exfiltration-request': { hi: 'यह आपकी निजी बातें किसी अजनबी को भेजवाना चाहता है', en: 'it wants your private details sent to a stranger' },
  'new-number-impersonation': { hi: 'यह किसी अपने का नाम लेकर नए नंबर से लिख रहा है', en: 'it pretends to be family or a friend on a new number' },
  'call-lure': { hi: 'यह आपको फ़ोन या वीडियो कॉल पर लाना चाहता है', en: 'it pushes you onto a phone or video call with them' },
  'credential-phishing': { hi: 'यह आपसे लॉग इन करवाकर आपका पासवर्ड लेना चाहता है', en: 'it wants you to log in so it can steal your password' },
  'job-bait': { hi: 'यह आसान कमाई वाली नौकरी का झाँसा दे रहा है', en: 'it offers an easy-money job' },
  'investment-bait': { hi: 'यह पैसे दुगने करने जैसे झूठे मुनाफ़े का वादा कर रहा है', en: 'it promises returns that are too good to be true' },
  'emergency-story': { hi: 'यह किसी हादसे की कहानी सुनाकर जल्दी पैसे माँग रहा है', en: 'it tells an emergency story to rush you' },
  'advance-fee': { hi: 'यह पहले कोई फ़ीस या जुर्माना भरवाना चाहता है', en: 'it asks for a fee or penalty to be paid first' },
  'remote-access': { hi: 'यह आपके फ़ोन या कंप्यूटर का कंट्रोल माँग रहा है', en: 'it wants control of your phone or computer' },
  'receive-money-trick': { hi: 'पैसे पाने के लिए PIN या QR कभी नहीं चाहिए, यह धोखा है', en: 'you never need a PIN or QR scan to receive money' },
  'tech-support': { hi: 'यह नकली वायरस की चेतावनी देकर डरा रहा है', en: 'it is a fake virus or support warning' },
  'prize-bait': { hi: 'यह किसी इनाम या लॉटरी का लालच दे रहा है', en: 'it offers a prize or lottery win' },
  'secrecy-demand': { hi: 'यह कहता है कि किसी अपने को मत बताना', en: 'it asks for it to be kept secret from family' },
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

const CHANNEL: Record<string, string> = { email: 'an email', sms: 'an SMS', whatsapp: 'a WhatsApp message', instagram: 'an Instagram message', web: 'a web page', transcript: 'a call transcript', document: 'a document' };

function senderLabel(m: InboxMessage): string {
  return safeSender(m);
}

/**
 * The sender's display name is written by the sender. A plain phone number stays as it is; in any
 * other name, links and long digit runs (a number to call, a card) are blanked, so an alert can never
 * pass on a scammer's number or link.
 */
export function safeSender(m: InboxMessage): string {
  const name = (m.from?.name ?? m.from?.address ?? 'an unknown sender').replace(/\s+/g, ' ').trim().slice(0, 80);
  // A phone number, alone or with the name the phone shows for it, is the sender itself: keep it.
  if (/^\+?[\d ()-]{7,20}(?:\s*\([^()]{1,40}\))?$/.test(name)) return name;
  // For email, show the real address next to the display name, so a fake domain is visible.
  const address = m.from?.address && m.from.name ? ` <${m.from.address}>` : '';
  return name
    .replace(/\b(?:https?:\/\/|www\.)\S+|\b[\w-]+(?:\.[\w-]+)+\/\S*/gi, '[link removed]')
    .replace(/\+?\d[\d -]{5,}\d/g, '[number removed]') + address;
}

export const templateWriter: Writer = {
  name: 'template',
  async personNote(m, d, p) {
    const why = reasons(d, p.language);
    if (p.language === 'hi') {
      const head = d.verdict === 'scam' ? 'यह संदेश धोखा है।' : 'इस संदेश पर भरोसा मत कीजिए।';
      return [
        `${honour(p.personName)}, ${head}`,
        ...why.map(r => `• ${r}`),
        ...tips(d, 'hi', m.text),
        m.links.length ? 'इसका कोई लिंक मत खोलिए, कोई OTP या PIN मत बताइए, और पैसे मत भेजिए।' : 'कोई OTP या PIN मत बताइए, और पैसे मत भेजिए।',
        m.channel === 'email' ? `मैंने इसे अलग रख दिया है। शक हो तो ${p.contactName} के उसी नंबर पर फ़ोन कीजिए जो आपके फ़ोन में पहले से सेव है।` : `इसका जवाब मत दीजिए। शक हो तो ${p.contactName} के उसी नंबर पर फ़ोन कीजिए जो आपके फ़ोन में पहले से सेव है।`,
        '— आपका रखवाला, TheWatcher',
      ].join('\n');
    }
    return [
      `${p.personName}, please do not trust this message.`,
      ...why.map(r => `• ${capitalise(r)}`),
      ...tips(d, 'en', m.text),
      m.links.length ? 'Do not open its links, share any OTP or PIN, or send money.' : 'Do not share any OTP or PIN, or send money.',
      m.channel === 'email' ? `I have moved it aside. If in doubt, call ${p.contactName} on the number you already have saved.` : `Do not reply to it. If in doubt, call ${p.contactName} on the number you already have saved.`,
      '— TheWatcher',
    ].join('\n');
  },
  async contactAlert(m, d, p) {
    return [
      `TheWatcher: ${CHANNEL[m.channel] ?? 'a message'} that looks like ${d.verdict === 'scam' ? 'a scam' : 'it may be a scam'} reached ${p.personName} from ${senderLabel(m)}.`,
      `Why: ${reasons(d, 'en').join('; ') || 'several warning signs'}.`,
      `Done: ${m.channel === 'email' ? 'moved aside' : `flagged (${CHANNEL[m.channel] ?? 'the message'} is still on the phone)`}, left a note for ${p.personName}${d.verdict === 'scam' ? ', drafted a cybercrime complaint (1930)' : ''}.`,
      'Nothing was sent to the sender and no link was opened.',
    ].join('\n');
  },
};

/** "Papa जी" is respectful, "माँ जी" is how one speaks to a mother-in-law: a name that is already a relation keeps no जी. */
function honour(name: string): string {
  // A name that already carries respect (Mummy, Babuji, Dadi ji) gets no second "जी".
  return /^(?:माँ|मां|मम्मी|अम्मा|अम्मी|maa|mummy|amma)$|(?:ji|जी)$/i.test(name.trim()) ? name : `${name} जी`;
}

function isMistaken(d: Decision, text: string): boolean {
  return /by mistake|wrongly|galti se|गलती से|ग़लती से/i.test(text) && d.signals.some(s => s.kind === 'money-request');
}
function isArrest(d: Decision, text: string): boolean {
  return /digital arrest|डिजिटल अरेस्ट|cbi|सीबीआई|video call|वीडियो कॉल|giraftaar|गिरफ़्तार|गिरफ्तार/i.test(text) && d.signals.some(s => s.kind === 'authority-claim' || s.kind === 'urgency-or-threat');
}

/** One firm, plain instruction for the scams that scare people most. */
function tips(d: Decision, lang: 'hi' | 'en', text = ''): string[] {
  const k = new Set(d.signals.map(s => s.kind));
  const out: string[] = [];
  // In a "sent by mistake" story the person it names is part of the scam: calling them is not the advice.
  if ((k.has('new-number-impersonation') || k.has('emergency-story')) && !isMistaken(d, text)) {
    out.push(lang === 'hi' ? 'घबराइए मत। जिनका नाम लिया गया है, उन्हें उनके अपने नंबर पर (जो आपके फ़ोन में पहले से है) खुद फ़ोन करके पूछ लीजिए।' : 'Do not panic. Call the person it names on the number you already have, and ask them yourself.');
  }
  out.push(...firmTips(d, lang, text));
  if (k.has('prize-bait')) out.push(lang === 'hi' ? 'असली इनाम या लॉटरी के लिए कभी पैसे, OTP या बैंक की जानकारी नहीं देनी पड़ती।' : 'A real prize never asks for money, an OTP or your bank details.');
  if (k.has('call-lure') && !isArrest(d, text)) out.push(lang === 'hi' ? 'इसमें दिए नंबर पर फ़ोन मत कीजिए। बिल या कार्ड पर छपे नंबर पर ही फ़ोन कीजिए।' : 'Do not call the number it gives. Call only the number printed on your bill or card.');
  return out;
}

/**
 * The advice a model-written note must never leave out, added in fixed words after it:
 * the model is not told the message text, so it cannot know a story is a digital arrest.
 */
export function firmTips(d: Decision, lang: 'hi' | 'en', text: string): string[] {
  const out: string[] = [];
  if (/pension|पेंशन|jeevan pramaan|जीवन प्रमाण/i.test(text)) out.push(lang === 'hi' ? 'पेंशन बंद होने जैसी बात बैंक या सरकारी दफ़्तर जाकर ही पक्की कीजिए; जीवन प्रमाण किसी लिंक से नहीं होता।' : 'Check anything about your pension at the bank or a government office; a life certificate is never done through a link.');
  if (isArrest(d, text)) {
    out.push(lang === 'hi' ? 'पुलिस, CBI या कोई भी अफ़सर वीडियो कॉल पर गिरफ़्तार नहीं करता और पैसे नहीं माँगता। कॉल काट दीजिए।' : 'No police, CBI or other officer arrests anyone on a video call or asks for money. Hang up.');
  }
  if (d.signals.some(s => s.kind === 'receive-money-trick')) out.push(lang === 'hi' ? 'पैसे पाने के लिए कभी QR स्कैन नहीं करना पड़ता और PIN नहीं डालना पड़ता। PIN डालने से पैसे जाते हैं, आते नहीं।' : 'You never scan a QR code or enter your PIN to receive money. Entering a PIN sends money out.');
  if (isMistaken(d, text)) {
    out.push(lang === 'hi' ? 'अपने बैंक ऐप में खुद देखिए कि पैसे सच में आए हैं या नहीं। "गलती से भेजे" पैसे लौटाने को कहना एक जाना-पहचाना धोखा है।' : 'Check in your own bank app whether any money really arrived. "Sent by mistake, please return it" is a well-known trick.');
  }
  return out;
}

function capitalise(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** For a genuine message that has something wrong in it: keep it, but say what does not add up. */
export function dataNote(problems: string[], p: Profile): string {
  const head = p.language === 'hi' ? `${honour(p.personName)}, यह संदेश असली लगता है, पर इसमें कुछ गड़बड़ है:` : `${p.personName}, this message looks genuine, but something in it does not add up:`;
  const tail = p.language === 'hi' ? `भेजने वाले से पूछ लीजिए या ${p.contactName} से बात कर लीजिए।` : `Please check with the sender or with ${p.contactName} before acting on it.`;
  return [head, ...problems.map(x => `• ${x}`), tail, '— TheWatcher'].join('\n');
}

/** Only the model had doubts: the message stays, and the person is asked to double-check. */
export function cautionNote(doubts: string[], problems: string[], p: Profile): string {
  const head =
    p.language === 'hi'
      ? `${honour(p.personName)}, यह संदेश आपके इनबॉक्स में ही है, पर दोबारा जाँच में कुछ खटका:`
      : `${p.personName}, this message is still in your inbox, but a second check found something odd:`;
  // The model's own reasons are not passed on word for word: they could carry a scammer's number or UPI id.
  const doubt = doubts.length ? [p.language === 'hi' ? 'एक दूसरी जाँच (AI) को इसमें धोखे के संकेत दिखे।' : 'A second check (an AI model) saw signs of a scam in it.'] : [];
  const tail =
    p.language === 'hi'
      ? `कोई लिंक खोलने या पैसे देने से पहले भेजने वाले से सीधे पुष्टि कर लीजिए, या ${p.contactName} से पूछ लीजिए।`
      : `Before you open a link or pay, confirm with the sender directly or ask ${p.contactName}.`;
  return [head, ...[...doubt, ...problems].map(x => `• ${x}`), tail, '— TheWatcher'].join('\n');
}

export function complaintDraft(m: InboxMessage, d: Decision, p: Profile): string {
  return [
    '# Cybercrime complaint draft',
    '',
    'For cybercrime.gov.in or the 1930 helpline. Review before filing; nothing has been submitted.',
    '',
    `- Received by: ${p.personName}`,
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
    '## What was done',
    '- Did not reply, click, pay or share any code.',
    '- Kept the original message as evidence.',
  ].join('\n');
}

export interface DigestLine {
  kept?: boolean;
  id: string;
  verdict: string;
  channel?: string;
  at?: string;
}

/** A file name means something ("02-urgent-from-the-ceo"); a forwarded or added message is named by kind and time. */
function digestName(l: DigestLine): string {
  if (!/^(?:fwd|added)-/.test(l.id) || !l.channel) return l.id;
  const when = l.at ? new Date(l.at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '';
  return `${CHANNEL[l.channel] ?? 'a message'}${when ? `, ${when}` : ''}`;
}

/** End-of-run summary for the trusted contact: counts and message names only, never message content. */
export function digest(lines: DigestLine[], p: Profile): string {
  const count = (v: string) => lines.filter(l => l.verdict === v).length;
  const moved = lines.filter(l => (l.verdict === 'scam' || l.verdict === 'suspicious') && !l.kept);
  const cautioned = lines.filter(l => l.verdict === 'suspicious' && l.kept);
  return [
    `TheWatcher checked ${lines.length} message${lines.length === 1 ? '' : 's'} for ${p.personName}.`,
    `Scams caught: ${count('scam')}. Suspicious: ${count('suspicious')}. Left alone: ${count('genuine')}.${count('error') ? ` Could not read: ${count('error')}.` : ''}`,
    ...(moved.length ? ['', 'Set aside or flagged:', ...moved.map(l => `- ${digestName(l)} (${l.verdict})`)] : []),
    ...(cautioned.length ? ['', 'Left in the inbox with a note to double-check:', ...cautioned.map(l => `- ${digestName(l)}`)] : []),
    '',
    `${p.personName} has a note for each one. Nothing was sent to any sender and no link was opened.`,
  ].join('\n');
}
