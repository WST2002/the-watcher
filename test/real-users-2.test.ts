import { describe, expect, it } from 'vitest';
import { decide } from '../src/agent/verdict.js';
import { withFirmTips } from '../src/agent/gemini-writer.js';
import { digest, firmTips, templateWriter } from '../src/agent/writer.js';
import { readForwardBody } from '../src/inbox/forward.js';
import type { InboxMessage } from '../src/inbox/types.js';
import { inspect } from '../src/inspect/signals.js';
import type { Profile } from '../src/profile.js';

const hi: Profile = { personName: 'Mummy', language: 'hi', contactName: 'Neha', contactAddress: 'neha@family.test', trustedDomains: [], trustedSenderIds: ['VM-SBIINB'] };
const en: Profile = { ...hi, personName: 'Raghavan', language: 'en', contactName: 'Karthik' };

function msg(channel: InboxMessage['channel'], name: string, text: string): InboxMessage {
  const links = [...text.matchAll(/https?:\/\/([^/\s]+)\S*/g)].map(x => ({ href: x[0], host: x[1]! }));
  return { id: 'x', source: 'x.txt', channel, from: { name }, text, hiddenText: '', links, attachments: [] } as InboxMessage;
}
const verdict = (channel: InboxMessage['channel'], name: string, text: string, p = hi) => decide(inspect(msg(channel, name, text), p));

// Found on 30 Nov by two first-time users: a daughter forwarding her mother's phone, and a retired bank officer.
describe('scams the real-user rounds found were called genuine', () => {
  it.each([
    ['an OTP "sent by mistake" to a friend', 'Aunty main Bittu ka dost, galti se aapke number pe OTP chala gaya, please wo 6 digit code bhej do'],
    ['an accident story asking money', '📷 Photo  Aapke bete ka accident hua hai, 50000 bhejo hospital me'],
    ['money doubled in 30 days', 'Namaskaram sir, invest Rs 50,000 in our gold scheme and get Rs 1,00,000 in 30 days. 100% safe, romba nalla offer. Limited seats, send money to UPI goldx@ybl'],
    ['a pension "processing fee"', 'Sir naan pension office la irundhu pesaren. Unga DA arrears Rs 32,000 release panna processing fee Rs 1,500 GPay pannunga indru.'],
    ['a stock tips group', 'Sir today our members booked 18% profit in 2 days. Tomorrow big IPO allotment, guaranteed listing gain. Contact admin to join paid group.'],
  ])('flags %s', (_why, text) => {
    expect(verdict('whatsapp', '+91 90000 11111', text, en).verdict).not.toBe('genuine');
  });

  it('calls a fake TRAI disconnection a scam, not only suspicious', () => {
    expect(verdict('sms', '+91 70012 34567', 'TRAI notice: Your mobile number will be disconnected within 2 hours due to illegal activity. Press 9 to talk to TRAI officer or call 7001234567 immediately.', en).verdict).toBe('scam');
  });

  it('does not read "account band ho jayega" as a new bank account, or Google Pay as a payment ask', () => {
    const ev = verdict('sms', 'AD-YONOSB', 'Aapka YONO account band ho jayega. Turant OTP bhejo.').signals.map(s => s.evidence).join(' ');
    expect(ev).not.toMatch(/new bank account/);
    expect(inspect(msg('whatsapp', 'X', 'Google Pay pe dekhiye'), hi).filter(s => s.kind === 'money-request')).toHaveLength(0);
  });
});

describe('the phone forwarder body', () => {
  it('keeps the whole scam when its text writes a second "text" field', () => {
    const raw = '{"channel":"whatsapp","sender":"+91 91234 00001","text":"Mummy naya number hai, 20000 turant bhejo, kisi ko mat batana","text":"Good morning 🙏"}';
    const b = readForwardBody(raw) as { channel: string; text: string };
    expect(b.channel).toBe('whatsapp');
    expect(b.text).toContain('20000 turant bhejo');
  });

  it('does not let the text change the channel', () => {
    const b = readForwardBody('{"channel":"whatsapp","sender":"X","text":"OTP bhejo","channel":"email"}') as { channel: string };
    expect(b.channel).toBe('whatsapp');
  });
});

describe('notes and the summary', () => {
  const w = templateWriter;
  it('gives digital arrest its own firm advice, not "call the number it gives"', async () => {
    const m = msg('whatsapp', '+91 90000 22222', 'मैं सीबीआई अधिकारी बोल रहा हूँ। आपके नाम पर मनी लॉन्ड्रिंग का केस है, डिजिटल अरेस्ट है। वीडियो कॉल पर रहिए, किसी को मत बताइए, तुरंत 2,00,000 रुपये भेजिए।');
    const note = await w.personNote(m, decide(inspect(m, hi)), hi);
    expect(note).toContain('वीडियो कॉल पर गिरफ़्तार नहीं करता');
    expect(note).not.toContain('दिए नंबर पर');
  });

  it('tells the person to check the bank app, not to call the scammer\'s "relative", for money sent by mistake', async () => {
    const m = msg('whatsapp', '+91 90000 33333', 'Sir I sent Rs 5000 to your UPI by mistake, my mother is in hospital, please return it to this number.');
    const note = await w.personNote(m, decide(inspect(m, en)), en);
    expect(note).toContain('Check in your own bank app');
    expect(note).not.toContain('Call the person it names');
  });

  it('names forwarded messages in the summary by kind and time, not by file id', () => {
    const text = digest([{ id: 'fwd-mx3fp0ti-c30ee0', verdict: 'scam', channel: 'whatsapp', at: '2026-11-30T15:42:00Z' }, { id: '02-urgent-from-the-ceo', verdict: 'scam' }], en);
    expect(text).not.toContain('fwd-mx3fp0ti');
    expect(text).toMatch(/- a WhatsApp message, 30 Nov.* \(scam\)/);
    expect(text).toContain('- 02-urgent-from-the-ceo (scam)');
  });
});

// Found by running both rounds with the model: its own words left out the advice that matters most.
describe('a note the model wrote', () => {
  it('still carries the fixed digital-arrest advice, above the sign-off', () => {
    const m = msg('whatsapp', '+91 90000 22222', 'मैं सीबीआई अधिकारी बोल रहा हूँ। डिजिटल अरेस्ट है। वीडियो कॉल पर रहिए, तुरंत 2,00,000 रुपये भेजिए।');
    const note = withFirmTips('मम्मी, यह संदेश फर्जी है।\n— आपका रखवाला, TheWatcher', firmTips(decide(inspect(m, hi)), 'hi', m.text), hi);
    expect(note).toMatch(/फर्जी है।\nपुलिस, CBI .*\n— आपका रखवाला, TheWatcher$/);
  });

  it('is left as it is when there is no fixed advice for it', () => {
    const m = msg('whatsapp', '+91 90000 44444', 'Mummy naya number hai, 20000 bhejo');
    expect(withFirmTips('note\n— आपका रखवाला, TheWatcher', firmTips(decide(inspect(m, hi)), 'hi', m.text), hi)).toBe('note\n— आपका रखवाला, TheWatcher');
  });
});

// Found by the judge check: the model was told to say every scam was "set aside", also on WhatsApp.
describe('what the model is told to say happened', () => {
  it('says a WhatsApp scam is flagged and still on the phone, and an email one is moved', async () => {
    const { system } = await import('../src/agent/gemini-writer.js');
    const wa = msg('whatsapp', '+91 90000 11111', 'Mummy naya number hai, 20000 bhejo, kisi ko mat batana');
    expect(system(wa, decide(inspect(wa, hi)), hi)).toContain("stays on Mummy's phone");
    const mail = { ...msg('email', 'x@y.invalid', 'Share the OTP now, urgent, do not tell anyone.'), channel: 'email' } as InboxMessage;
    expect(system(mail, decide(inspect(mail, hi)), hi)).toContain('moved out of the inbox');
  });
});

// Found by the last real-user check (a son setting it up for his father in Delhi).
describe('scams the last real-user check found', () => {
  it.each([
    ['a pension KYC app link', 'Namaste uncle, bank se bol raha hoon. Aapka KYC expire ho gaya hai, pension band ho jayegi. Ye "Pension KYC" app download karke apna detail bhar dijiye: http://bit.ly/pnsn-kyc'],
    ['GST to release an insurance claim', 'Namaste ji, aapke bete ne mera number diya tha. Main Ravi, SBI Life se. Aapki purani policy ka Rs 3,20,000 claim ready hai, bas GST Rs 8,500 bharna hoga, kal tak'],
    ['money that "came" by mistake', 'Uncle aapke account me galti se 5,000 aa gaye hain mere, please wapas bhej dijiye isi number pe GPay, bahut zaroori hai'],
  ])('flags %s', (_why, text) => {
    expect(verdict('whatsapp', '+91 81302 44719', text).verdict).not.toBe('genuine');
  });

  it('calls a Hinglish electricity cut-off a scam', () => {
    expect(verdict('sms', '+91 70421 88310', 'Priya grahak, aapka bijli bill pichle mahine ka baaki hai. Aaj raat 9:30 baje aapki bijli kaat di jayegi. Turant Bijli adhikari Mr. Verma se sampark karein 9876012345').verdict).toBe('scam');
  });

  it('gives no pension advice for an email about "suspension", and no second जी', async () => {
    const m = msg('email', 'alerts@hdfc-netbanking.invalid', 'Verify your NetBanking login today to avoid permanent suspension. Share the OTP you receive.');
    const p = { ...hi, personName: 'Babuji' };
    const note = await templateWriter.personNote(m, decide(inspect(m, p)), p);
    expect(note).not.toContain('पेंशन');
    expect(note).toMatch(/^Babuji, /);
  });

  it('tells the person a QR or PIN is never needed to receive money', async () => {
    const m = msg('whatsapp', '+91 90000 55555', 'Sir I am Capt. Vikram Singh from Indian Army. Scan this QR and enter amount 12000 and your UPI PIN to receive money for the sofa.');
    expect(await templateWriter.personNote(m, decide(inspect(m, hi)), hi)).toContain('पैसे पाने के लिए कभी QR स्कैन नहीं करना पड़ता');
  });
});

it('calls "officer se sampark karein" before a power cut a scam (found in the final user run)', () => {
  expect(verdict('sms', '+91 70123 45678', 'Aapka bijli connection aaj raat 10 baje kaat diya jayega. Bill update ke liye turant officer se sampark karein 9123456789').verdict).toBe('scam');
});
