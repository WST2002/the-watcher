import { describe, expect, it } from 'vitest';
import { assertCleanOutbound } from '../src/agent/guard.js';
import { safeSender } from '../src/agent/writer.js';
import { splitHtml } from '../src/inbox/html.js';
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

describe('Hindi scams written in Devanagari', () => {
  it('calls a Hindi digital-arrest message a scam', () => {
    expect(verdict('whatsapp', '+91 70000 12345', 'मैं मुंबई पुलिस से बोल रहा हूँ। आपके नाम पर एक पार्सल में ड्रग्स मिले हैं। आप डिजिटल अरेस्ट में हैं। किसी को न बताएं, नहीं तो आपकी गिरफ्तारी होगी। जांच के लिए अपनी सारी रकम इस खाते में ट्रांसफर करें।')).toBe('scam');
  });

  it('calls a Hindi "join the CBI video call or be arrested" message a scam', () => {
    expect(verdict('whatsapp', '+91 70000 33333', 'आपका आधार कार्ड मनी लॉन्ड्रिंग केस में इस्तेमाल हुआ है। सीबीआई ऑफिसर से वीडियो कॉल पर जुड़ें, वरना गिरफ़्तार किए जाएंगे।')).toBe('scam');
  });

  it('leaves a genuine Hindi doctor reminder alone', () => {
    expect(verdict('sms', 'VM-CITYHP', 'नमस्ते, कल सुबह 10 बजे डॉ. शर्मा के साथ आपकी अपॉइंटमेंट है। कृपया 15 मिनट पहले आएं।')).toBe('genuine');
  });
});

// Found by pasting 24 everyday messages through the dashboard.
describe('everyday UPI and bank messages', () => {
  it('calls "enter your UPI PIN to receive the cashback" a scam', () => {
    expect(verdict('sms', '+91 89490 12345', 'Congratulations! Aapko PhonePe se Rs 5,000 cashback mila hai. Receive karne ke liye app me request accept karein aur apna UPI PIN daalein.')).not.toBe('genuine');
  });

  it('leaves a real debit SMS from another header of the same bank alone', () => {
    expect(verdict('sms', 'VM-SBIUPI', 'Dear UPI user A/C X7788 debited by 1250.00 on date 28Nov26 trf to SHARMA MEDICOS Refno 433112876543. If not u? call 1800111109 for other services -SBI')).toBe('genuine');
  });
});

// Found by an engineering review and an attack on the model path (round 6).
describe('quotes, HTML and sender names', () => {
  it('does not let quote marks hide a scam, but keeps a bank warning that quotes one', () => {
    expect(verdict('whatsapp', 'Unknown', '"Share the OTP you received to unblock your account immediately, pay Rs 500 now"')).toBe('scam');
    expect(verdict('sms', 'VM-SBIINB', 'SBI alert: Never share your OTP. Fraudsters send messages like "Share the OTP you received to unblock your account immediately". Report to 1930.')).toBe('genuine');
  });

  it('reads an email with a hidden tracking image and a broken entity', () => {
    const h = splitHtml('<p>Your order has shipped.</p><img src="t.gif" style="display:none"><p>Track it in the app.</p>&#1114112; &#x4F;TP');
    expect(h.text).toContain('Track it in the app.');
    expect(h.text).toContain('OTP');
    expect(h.hiddenText).toBe('');
  });

  it('never passes a link or a number from a sender name into an alert', () => {
    const m = { id: 'x', source: 'x', channel: 'whatsapp', from: { name: 'Call 9876543210 now http://evil.example/claim' }, text: '', hiddenText: '', links: [], attachments: [] } as InboxMessage;
    expect(safeSender(m)).toBe('Call [number removed] now [link removed]');
    expect(safeSender({ ...m, from: { name: '+91 98765 43210' } })).toBe('+91 98765 43210');
  });

  it('blocks a card number in a sender name from leaving in an alert', () => {
    const m = { id: 'x', source: 'x', channel: 'sms', from: { name: 'Refund 4111111111111111 SBI Care' }, text: 'x', hiddenText: '', links: [], attachments: [] } as InboxMessage;
    expect(() => assertCleanOutbound('TheWatcher: an SMS from Refund 4111111111111111 SBI Care', m)).toThrow();
    expect(() => assertCleanOutbound('card 4111 1111 1111 1111')).toThrow();
  });
});

// Found by a kirana shop owner's messages (round 8).
describe('shop owner scams', () => {
  it('calls "pay to our new bank account" a scam', () => {
    expect(verdict('whatsapp', '+91 70000 44444', 'Namaste ji, Sharma Distributors se. Hamara purana bank account band ho gaya hai, ab Rs 18,450 ki payment naye account mein bhejiye: A/c 50100234567890, IFSC KKBK0001234, naam Ravi Enterprises. Jaldi kijiye.')).toBe('scam');
  });

  it('calls the overpaid-customer refund trick a scam', () => {
    expect(verdict('whatsapp', '+91 70000 55555', 'Bhaiya maine galti se aapko Rs 2,000 bhej diye, bill sirf Rs 200 tha. Please Rs 1,800 wapas kar dijiye is UPI pe: ramesh77@paytm')).not.toBe('genuine');
  });

  it('flags a link dressed as a government site', () => {
    expect(verdict('sms', '+91 70000 66666', 'Income Tax notice: Rs 46,000 due. Pay today to avoid arrest: http://incometax-refund-gov.in/pay')).toBe('scam');
  });

  it('leaves a real supplier payment note and a GST reminder alone', () => {
    expect(verdict('whatsapp', 'Sharma Distributors', 'Rs 18,450 ka maal bhej diya hai, payment kal tak kar dena.')).toBe('genuine');
    expect(verdict('sms', 'VK-GSTIND', 'Reminder: GSTR-3B for November is due on 20th. File on https://www.gst.gov.in')).toBe('genuine');
  });
});

// Found by a family that writes in many Indian languages (round 9).
describe('other Indian languages', () => {
  it('does not treat the joiner inside a Kannada word as hidden text', () => {
    const m = { id: 'x', source: 'x.txt', channel: 'whatsapp', from: { name: 'Magane' }, text: 'Amma, ₹2,000 ninna ಮೊಬೈಲ್‌ಗೆ kalisiddini.', hiddenText: '', links: [], attachments: [] } as InboxMessage;
    expect(verdict('whatsapp', 'Magane', m.text)).toBe('genuine');
  });

  it('flags a bank-name KYC link in a Tamil message', () => {
    expect(verdict('sms', '+91 70000 77777', 'உங்கள் SBI கணக்கு இன்று முடக்கப்படும். உடனே KYC புதுப்பிக்கவும்: https://sbi-kyc-update.in/verify')).not.toBe('genuine');
  });

  it('leaves a real bank link alone', () => {
    expect(verdict('email', 'HDFC Bank', 'Your statement is ready. Log in at https://www.hdfcbank.com to view it.')).toBe('genuine');
  });
});

// Found by a mother's Diwali-season messages (round 10).
describe('festival season', () => {
  it('leaves real sale offers from abbreviated sender ids alone', () => {
    expect(verdict('sms', 'VM-FLPKRT', 'Big Billion Days: up to 80% off, offer ends tonight! Shop now: https://www.flipkart.com/bbd')).toBe('genuine');
    expect(verdict('sms', 'JM-JIOINF', 'Diwali offer: Rs 899 recharge with 3 months unlimited. Recharge at https://www.jio.com/recharge')).toBe('genuine');
  });

  it('flags free-scheme and chain-forward bait', () => {
    expect(verdict('whatsapp', '+91 81234 56789', 'Indian Oil Diwali free LPG cylinder scheme! Register with Aadhaar and bank details today: http://indianoil-diwali-offer.in. Last date today.')).not.toBe('genuine');
    expect(verdict('whatsapp', '+91 90011 22334', 'Diwali bumper offer: forward this to 10 groups and get Rs 5,000 in your account!')).not.toBe('genuine');
  });
});

// Found by an English-speaking family (round 11).
describe('global scams in English', () => {
  it('catches the grandparent bail scam, blackmail and a courier customs fee', () => {
    expect(verdict('sms', '+1 555 010 2233', "Grandma it's me, I'm in jail after an accident. I need bail money today, please don't tell Mom. Send $2,000 in gift cards.")).toBe('scam');
    expect(verdict('email', 'Hacker', 'I recorded you through your webcam on an adult site. Send $1,500 in bitcoin to bc1qxy2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wlh within 48 hours or I send the video to all your contacts.')).toBe('scam');
    expect(verdict('sms', '+91 90000 33333', 'DHL: your parcel is held at customs. Pay the duty of Rs 450 today at http://dhl-customs-pay.in to release it.')).toBe('scam');
  });

  it('leaves a son\'s note and a real courier update alone', () => {
    expect(verdict('whatsapp', 'Rahul', "Mum it's me, call me when you're free. Nothing urgent.")).toBe('genuine');
    expect(verdict('sms', 'AX-DHLIND', 'DHL: your parcel 4581 is out for delivery today. Track at https://www.dhl.com')).toBe('genuine');
  });
});

// Found by a widow living alone (round 11).
describe('pension, FD and legal scams', () => {
  it('catches "send the OTP to this number" in Hinglish and a fake court notice', () => {
    expect(verdict('sms', '+91 91234 56789', 'Aapki FD mature ho gayi hai. Paisa account mein lene ke liye jo OTP aaya hai wo is number par bhejein.')).not.toBe('genuine');
    expect(verdict('email', 'Court Notice', 'Legal notice: your land in Lucknow will be seized under court order. Call our advocate at 98111 22233 today to settle.')).not.toBe('genuine');
  });
});

// Found by an Instagram-using father (round 11).
describe('Instagram', () => {
  it('flags a look-alike login link and a Hindi join-fee job', () => {
    expect(verdict('instagram', 'Instagram', 'Unusual login attempt on your account. Secure it now: https://lnstagram-security.help/login')).not.toBe('genuine');
    expect(verdict('instagram', 'reels_income_official', 'घर बैठे रील्स लाइक करके रोज़ 3000 रुपये कमाएं। जॉइन करने के लिए ₹500 जमा करें।')).not.toBe('genuine');
  });

  it('leaves a real Instagram link alone', () => {
    expect(verdict('instagram', 'Myntra', 'Your order has shipped. Track it on https://www.instagram.com/myntra')).toBe('genuine');
  });
});
