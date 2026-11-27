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
  it('catches a Hinglish or Hindi ask for the OTP, PIN or Aadhaar', () => {
    expect(kinds('OTP batao jaldi, account band ho jayega')).toContain('secret-request');
    expect(verdict('OTP batao jaldi, account band ho jayega')).toBe('scam');
    expect(kinds('Sir aapka KYC pending hai, apna ATM PIN bhej do')).toContain('secret-request');
    expect(kinds('Jaldi se bhejo apna OTP, delivery ruk jayegi')).toContain('secret-request');
    expect(kinds('बैंक से बोल रहे हैं, आपके फ़ोन पर आया ओटीपी बताइए')).toContain('secret-request');
  });

  it('does not read Hinglish safety advice about the OTP as an ask', () => {
    expect(kinds('OTP kisi ko mat batao, bank kabhi nahi poochta')).not.toContain('secret-request');
    expect(kinds('ओटीपी किसी को मत बताइए')).not.toContain('secret-request');
  });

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

describe('fee, remote-access and support scams', () => {
  it('flags a fee you must pay to release money', () => {
    expect(kinds('Your insurance claim of Rs 1,20,000 is approved. Deposit the processing fee of Rs 4,000 to release the payment.')).toContain('advance-fee');
  });

  it('flags a request to install a remote-access app', () => {
    expect(kinds('Bank support here. Download TeamViewer QuickSupport and tell me the 9-digit code to fix your account.')).toContain('remote-access');
  });

  it('flags the "scan to receive money" trick', () => {
    expect(kinds('I will pay for the bike now. Scan this QR and enter your UPI PIN to receive Rs 25,000.')).toContain('receive-money-trick');
  });

  it('flags a fake virus warning with a support number', () => {
    expect(kinds('Warning: your phone is infected with a virus. Call Windows support now and do not turn off your device.')).toContain('tech-support');
  });

  it('reads "this is my friend\'s number" in Hinglish as a stranger posing as family', () => {
    expect(kinds('Mummy mera phone chori ho gaya, ye dost ka number hai. 8000 is UPI pe bhej do.')).toEqual(expect.arrayContaining(['new-number-impersonation', 'money-request']));
  });

  it('leaves a genuine refund receipt and a genuine support reply alone', () => {
    expect(verdict('Your refund of Rs 799 has been credited to your original payment method.', 'AX-AMAZON')).toBe('genuine');
    expect(verdict('Thanks for contacting us. Your complaint 44812 is resolved. Reply if you need more help.', 'AD-AIRTEL')).toBe('genuine');
  });
});

describe('receipts and safety advice are not scams', () => {
  it('does not read a payment receipt or a delivery time as a money ask or a threat', () => {
    const k = kinds('Your order is confirmed. Rs 389 paid by UPI. Your food will arrive in 30 minutes.', 'AX-ZOMATO');
    expect(k).not.toContain('money-request');
    expect(k).not.toContain('urgency-or-threat');
  });

  it('does not read "never tell anyone your PIN" as a demand for secrecy', () => {
    expect(kinds('Maine UPI set kar diya hai. Kisi ko PIN mat batana, bank wale bhi kabhi nahi maangte.', 'Bhaiya')).not.toContain('secrecy-demand');
    expect(kinds('Do not tell anyone your OTP, not even someone who says they are from the bank.', 'Riya')).not.toContain('secrecy-demand');
  });

  it('still reads a real money ask and a real secrecy demand', () => {
    expect(kinds('Send Rs 5,000 on UPI now and do not tell anyone at home.')).toEqual(expect.arrayContaining(['money-request', 'secrecy-demand']));
  });
});
