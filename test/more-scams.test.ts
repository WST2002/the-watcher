import { describe, expect, it } from 'vitest';
import { decide } from '../src/agent/verdict.js';
import type { InboxMessage } from '../src/inbox/types.js';
import { inspect } from '../src/inspect/signals.js';
import type { Profile } from '../src/profile.js';

const profile: Profile = {
  personName: 'Papa', language: 'hi', contactName: 'Riya', contactAddress: 'riya@family.test',
  trustedDomains: [], trustedSenderIds: ['VM-SBIINB'],
};

const msg = (text: string, from = '+91 00000 12345', channel: InboxMessage['channel'] = 'whatsapp'): InboxMessage => ({
  id: 't', source: 't.txt', channel, from: { name: from }, text, hiddenText: '', links: [], attachments: [],
});
const kinds = (text: string, from?: string) => inspect(msg(text, from), profile).map(s => s.kind);
const verdict = (text: string, from?: string) => decide(inspect(msg(text, from), profile)).verdict;

describe('Hinglish and Hindi scams', () => {
  it('reads pressure, secrecy and money asks written in Hinglish', () => {
    const k = kinds('Beta main tumhari chachi, ye mera naya number hai. Turant 20000 bhejo, ghar pe kisi ko mat batana.');
    expect(k).toEqual(expect.arrayContaining(['new-number-impersonation', 'urgency-or-threat', 'money-request', 'secrecy-demand']));
  });

  it('reads the same in Devanagari', () => {
    const k = kinds('मैं आपकी भतीजी हूँ, यह मेरा नया नंबर है। अभी 10000 रुपये भेज दीजिए, किसी को मत बताना।');
    expect(k).toEqual(expect.arrayContaining(['new-number-impersonation', 'urgency-or-threat', 'money-request', 'secrecy-demand']));
  });

  it('catches a Hinglish police threat', () => {
    expect(verdict('Aapke pati ko police ne pakad liya hai, abhi 30000 bhejiye warna case ho jayega.')).toBe('scam');
  });

  it('catches a Hindi disconnection threat with an officer to call', () => {
    expect(verdict('आपका गैस कनेक्शन आज बंद हो जाएगा। तुरंत अधिकारी से संपर्क करें।', 'VM-GASKYC')).not.toBe('genuine');
  });

  it('leaves ordinary Hinglish family chat alone', () => {
    expect(verdict('Mummy main shaam ko aa jaungi, khana bana ke rakhna. Paise ki tension mat lo.', 'Riya')).toBe('genuine');
    expect(verdict('पापा, कल सुबह मंदिर चलेंगे। दवाई टाइम पर ले लेना।', 'Bhaiya')).toBe('genuine');
  });
});

describe('more scam families', () => {
  it('flags credential phishing', () => {
    expect(kinds('Your account has been locked. Verify your account by logging in here within 12 hours.', 'secure@bank-verify.invalid')).toContain('credential-phishing');
  });

  it('flags job bait that asks for a fee', () => {
    const k = kinds('Work from home and earn Rs 4000 daily. Pay the joining fee of Rs 799 to start today.');
    expect(k).toContain('job-bait');
  });

  it('flags investment bait', () => {
    expect(kinds('Guaranteed returns of 40% in 2 weeks. Double your money with our trading group.')).toContain('investment-bait');
  });

  it('flags an emergency story used to rush money', () => {
    expect(kinds('Your son met with an accident and is in hospital. Send 50000 now for the operation.')).toContain('emergency-story');
  });

  it('does not treat a genuine new-login notice as phishing', () => {
    expect(kinds('A new sign-in to your account from Chrome. If this was you, you do not need to do anything.', 'no-reply@accounts.example.com')).not.toContain('credential-phishing');
  });
});

describe('digital arrest wording', () => {
  it('flags "stay on the video call" and "safe account" pressure', () => {
    expect(verdict('This is the cyber cell. Your Aadhaar is linked to a money laundering case. Stay on the video call and move your savings to the RBI safe account.')).not.toBe('genuine');
  });
});
