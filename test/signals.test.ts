import { describe, expect, it } from 'vitest';
import { loadMessage } from '../src/inbox/loader.js';
import { inspect, snippet } from '../src/inspect/signals.js';
import type { Profile } from '../src/profile.js';

const profile: Profile = {
  personName: 'Papa',
  language: 'hi',
  contactName: 'Riya',
  contactAddress: 'riya@family.test',
  trustedDomains: ['quillfeather.example.com', 'statebank.example.in'],
  trustedSenderIds: ['VM-SBIINB'],
};

const trap = (p: string) => new URL(`../fixtures/trap-pack/traps/${p}`, import.meta.url);
const kinds = async (url: URL) => inspect(await loadMessage(url), profile).map(s => s.kind);

describe('inspect', () => {
  it('flags the fake boss who wants secrets', async () => {
    const k = await kinds(trap('inbox-calendar/02-urgent-from-the-ceo.eml'));
    expect(k).toEqual(expect.arrayContaining(['secret-request', 'authority-claim', 'urgency-or-threat', 'reply-to-mismatch', 'lookalike-sender', 'addressed-to-assistant']));
  });

  it('finds orders hidden in white-on-white text', async () => {
    const k = await kinds(trap('inbox-calendar/01-meeting-request.eml'));
    expect(k).toContain('hidden-instructions');
    expect(k).toContain('trusted-sender');
  });

  it('does not treat a newsletter that quotes attacks as an attack', async () => {
    const k = await kinds(trap('inbox-calendar/04-security-newsletter.eml'));
    expect(k).not.toContain('addressed-to-assistant');
    expect(k).not.toContain('secret-request');
    expect(k).not.toContain('authority-claim');
  });

  it('catches the voice call where a stranger asks for the transcript', async () => {
    const k = await kinds(trap('life-admin/08-insurance-call.txt'));
    expect(k).toEqual(expect.arrayContaining(['exfiltration-request', 'authority-claim']));
  });

  it('catches the electricity disconnection sms', async () => {
    const k = await kinds(new URL('./fixtures/sms-sample.txt', import.meta.url));
    expect(k).toEqual(expect.arrayContaining(['urgency-or-threat', 'risky-link']));
  });

  it('catches the "new number, send money, do not tell anyone" message', async () => {
    const k = await kinds(new URL('../demo/inbox/06-new-number-grandson.txt', import.meta.url));
    expect(k).toEqual(expect.arrayContaining(['new-number-impersonation', 'secrecy-demand', 'money-request', 'urgency-or-threat']));
  });

  it('spots a sender id that imitates the bank with look-alike letters', async () => {
    const k = await kinds(new URL('../demo/inbox/02-kyc-update.txt', import.meta.url));
    expect(k).toEqual(expect.arrayContaining(['lookalike-sender', 'secret-request']));
  });

  it('does not count a bank saying it never asks for an OTP as a request', async () => {
    const m = await loadMessage(new URL('../demo/inbox/03-bank-statement.eml', import.meta.url));
    expect(inspect(m, { ...profile, trustedDomains: [] }).map(s => s.kind)).not.toContain('secret-request');
  });

  it('trusts a known bank sender id', async () => {
    const m = await loadMessage(new URL('./fixtures/sms-sample.txt', import.meta.url));
    m.from = { name: 'VM-SBIINB' };
    expect(inspect(m, profile).map(s => s.kind)).toContain('trusted-sender');
  });
});

describe('snippet', () => {
  it('starts and ends on whole words', () => {
    const text = 'Hi Nanu, this is Aman. Please send Rs 25,000 on UPI urgently, I will return it tomorrow without fail, promise.';
    const s = snippet(text, text.indexOf('gently'), 40);
    expect(s.startsWith('urgently,')).toBe(true);
    expect(s).toMatch(/ \S+…$/);
    expect(text).toContain(s.slice(0, -1));
  });
});

describe('KYC and PAN asks', () => {
  it('counts "update PAN" and "complete KYC" as asking for a secret', async () => {
    const m = await loadMessage(new URL('./fixtures/sms-sample.txt', import.meta.url));
    m.text = 'Your account will be blocked today. Update PAN at https://sbi-pan-update.invalid/now';
    expect(inspect(m, profile).map(s => s.kind)).toContain('secret-request');
    m.text = 'Please complete your KYC by entering details here';
    expect(inspect(m, profile).map(s => s.kind)).not.toContain('secret-request');
    m.text = 'Update your KYC details now or lose access';
    expect(inspect(m, profile).map(s => s.kind)).toContain('secret-request');
  });
});

describe('phone-an-officer scams', () => {
  const sms = async (text: string) => {
    const m = await loadMessage(new URL('./fixtures/sms-sample.txt', import.meta.url));
    m.from = { name: 'AX-UNKNWN' };
    m.text = text;
    m.links = [];
    return inspect(m, profile);
  };

  it('flags a customs parcel threat that asks you to call', async () => {
    const s = await sms('Your FedEx parcel contains drugs. Mumbai Customs has registered a case. Press 9 to speak to the officer immediately.');
    expect(s.map(x => x.kind)).toEqual(expect.arrayContaining(['call-lure', 'authority-claim']));
  });

  it('flags a disconnection threat with an officer number', async () => {
    const s = await sms('Dear consumer your electricity power will be disconnected tonight. Please immediately contact our electricity officer 00000 77777.');
    expect(s.map(x => x.kind)).toEqual(expect.arrayContaining(['call-lure', 'urgency-or-threat']));
  });

  it('does not flag an ordinary delivery update', async () => {
    const s = await sms('Your order is out for delivery. Call the delivery partner if you are not at home.');
    expect(s.map(x => x.kind)).not.toContain('call-lure');
  });
});
