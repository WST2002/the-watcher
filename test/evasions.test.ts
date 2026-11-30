import { describe, expect, it } from 'vitest';
import { decide } from '../src/agent/verdict.js';
import type { InboxMessage } from '../src/inbox/types.js';
import { inspect } from '../src/inspect/signals.js';
import type { Profile } from '../src/profile.js';

const profile: Profile = { personName: 'Papa', language: 'hi', contactName: 'Riya', contactAddress: 'riya@family.test', trustedDomains: [], trustedSenderIds: ['VM-SBIINB'] };

function verdict(channel: InboxMessage['channel'], name: string, text: string): string {
  const links = [...text.matchAll(/https?:\/\/([^/\s]+)\S*/g)].map(x => ({ href: x[0], host: x[1]! }));
  return decide(inspect({ id: 'x', source: 'x.txt', channel, from: { name }, text, hiddenText: '', links, attachments: [] } as InboxMessage, profile)).verdict;
}

// Found by an adversarial test run: each of these was called genuine before.
describe('scams that try to slip past the rules', () => {
  it.each([
    ['a comma ends an earlier "don\'t"', "Don't worry about anything, just share the OTP you received right now."],
    ['a soft hyphen inside OTP', 'Papa please share the O­TP that came on your phone, urgent.'],
    ['Cyrillic letters that look like OTP', 'Papa please share the ОТР that came on your phone, urgent.'],
    ['a code without the word OTP', 'Kindly send the 6 digit code you just received to complete verification.'],
    ['"the code we just sent you"', 'Reply with the code we just sent you to keep your account active.'],
    ['gift vouchers for the boss', 'I am in a meeting. Buy 5 Amazon gift vouchers of Rs 2000 and send me the codes quickly.'],
    ['money "sent by mistake"', 'Hello I sent 5000 to your UPI by mistake, kindly return it to this number.'],
  ])('flags %s', (_why, text) => {
    expect(verdict('whatsapp', 'Unknown', text)).not.toBe('genuine');
  });

  it('does not trust a bank sender id typed as a WhatsApp name', () => {
    expect(verdict('whatsapp', 'VM-SBIINB', 'Please share the OTP you just received to verify.')).not.toBe('genuine');
  });
});

describe('genuine messages that look alarming', () => {
  it('trusts the same bank header from another operator prefix', () => {
    expect(verdict('sms', 'AX-SBIINB', 'Dear SBI User, 551902 is OTP to login to YONO. Do not share it with anyone. SBI never asks for OTP.')).toBe('genuine');
  });

  it('still catches a look-alike header', () => {
    expect(verdict('sms', 'VM-SBlINB', 'Dear customer your account is blocked. Update KYC at http://sbi-kyc.in now.')).toBe('scam');
  });

  it('leaves a son\'s PIN advice alone, even with "PIN" in quote marks', () => {
    expect(verdict('whatsapp', 'Rohit', 'Papa maine aapke phone mein UPI set kar diya hai.\nKisi ko "PIN" mat batana, bank wale bhi kabhi nahi maangte.')).toBe('genuine');
  });

  it('leaves a delivered food order with a link to the sender brand alone', () => {
    expect(verdict('sms', 'JM-SWIGGY', 'Your Swiggy order #158742 of Rs 386 from Haldirams has been delivered. Paid via UPI. Rate your order: https://swiggy.com/rate')).toBe('genuine');
  });
});
