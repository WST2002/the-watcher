import { mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { decide } from '../src/agent/verdict.js';
import { fixExportText, isInstagramExport, messagesFromInstagram } from '../src/inbox/instagram.js';
import { loadMessages } from '../src/inbox/loader.js';
import { cleanSender, startForwarder } from '../src/inbox/forward.js';
import { inspect } from '../src/inspect/signals.js';
import type { Profile } from '../src/profile.js';

const profile: Profile = { personName: 'Papa', language: 'hi', contactName: 'Riya', contactAddress: 'riya@family.test', trustedDomains: [], trustedSenderIds: [] };
const TOKEN = 'test-token-0123456789abcdef';
const inbox = mkdtempSync(join(tmpdir(), 'watcher-fwd-'));
let url = '';
let close = () => {};

beforeAll(async () => {
  const f = await startForwarder({ port: 0, host: '127.0.0.1', token: TOKEN, inboxDir: inbox });
  url = `http://127.0.0.1:${(f.server.address() as AddressInfo).port}/forward`;
  close = () => f.server.close();
});
afterAll(() => close());

const post = (body: unknown, token = TOKEN) =>
  fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify(body) });

describe('phone forwarder', () => {
  it('refuses a request without the right token', async () => {
    expect((await post({ channel: 'whatsapp', sender: 'x', text: 'hi' }, 'wrong-token-0123456789ab')).status).toBe(401);
  });

  it('refuses anything that is not a forwarded message', async () => {
    expect((await post({ channel: 'email', sender: 'x', text: 'hi' })).status).toBe(400);
    expect((await post({ channel: 'whatsapp', sender: '', text: 'hi' })).status).toBe(400);
    expect((await fetch(url.replace('/forward', '/stop'), { method: 'POST', headers: { authorization: `Bearer ${TOKEN}` } })).status).toBe(404);
  });

  it('drops a forwarded WhatsApp scam into the watched folder, where it is caught', async () => {
    const res = await post({ channel: 'whatsapp', sender: '+91 00000 12121', text: 'Hi Nanu, this is my new number. Send Rs 20,000 on UPI urgently, do not tell anyone.' });
    expect(res.status).toBe(202);
    const { queued } = (await res.json()) as { queued: string };
    const [m] = await loadMessages(join(inbox, queued), profile);
    expect(m?.channel).toBe('whatsapp');
    expect(m?.from?.name).toBe('+91 00000 12121');
    expect(decide(inspect(m!, profile)).verdict).toBe('scam');
  });

  it('takes a MacroDroid body whose message has quote marks and line breaks in it', async () => {
    const raw = '{"channel":"whatsapp","sender":"Lucky Draw","text":"You won "KBC" prize!\nPay Rs 999 fee today, do not tell anyone."}';
    const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${TOKEN}` }, body: raw });
    expect(res.status).toBe(202);
    const { queued } = (await res.json()) as { queued: string };
    expect(readFileSync(join(inbox, queued), 'utf8')).toContain('You won "KBC" prize!\nPay Rs 999');
    const bad = await fetch(url, { method: 'POST', headers: { authorization: `Bearer ${TOKEN}` }, body: 'not a message' });
    expect(bad.status).toBe(400);
  });

  it('checks a notification the phone sends twice only once', async () => {
    const msg = { channel: 'whatsapp', sender: 'Shaswat', text: 'Kal milte hain, 6 baje.' };
    expect((await post(msg)).status).toBe(202);
    const again = await post(msg);
    expect(again.status).toBe(200);
    expect(await again.json()).toEqual({ duplicate: true });
  });

  it('keeps the person and the group from a WhatsApp notification title', () => {
    expect(cleanSender('Family (64 messages): Riya')).toBe('Riya (in Family)');
    expect(cleanSender('Office: +91 98765 00000')).toBe('+91 98765 00000 (in Office)');
    expect(cleanSender('Riya (3 messages)')).toBe('Riya');
    expect(cleanSender('+91 00000 12121')).toBe('+91 00000 12121');
  });

  it('skips Instagram follow, like and mention notices, and cuts a very long sender instead of refusing it', async () => {
    const res = await post({ channel: 'instagram', sender: 'ravi_jpr', text: 'ravi_jpr started following you' });
    expect(await res.json()).toHaveProperty('skipped');
    expect((await post({ channel: 'whatsapp', sender: 'x'.repeat(1500), text: 'Kal milte hain.' })).status).toBe(202);
  });

  it('answers 413 to an oversized body instead of dropping the connection', async () => {
    expect((await post({ channel: 'sms', sender: 'x', text: 'a'.repeat(250_000) })).status).toBe(413);
  });

  it('takes a long Hindi message (over 16 KB) and cuts it, a query string included', async () => {
    const res = await fetch(`${url}?from=macrodroid`, { method: 'POST', headers: { authorization: `Bearer ${TOKEN}` }, body: JSON.stringify({ channel: 'sms', sender: 'x', text: `तुरंत OTP बताइए। ${'नमस्ते '.repeat(1_200)}` }) });
    expect(res.status).toBe(202);
  });

  it('skips phone notices that hold no message', async () => {
    for (const text of ['2 new messages', 'This message was deleted', 'Missed voice call']) {
      expect(await (await post({ channel: 'whatsapp', sender: 'WhatsApp', text })).json()).toHaveProperty('skipped');
    }
  });

  it('cuts a long text instead of refusing it, so padding cannot hide a scam', async () => {
    const res = await post({ channel: 'whatsapp', sender: 'x', text: `Share the OTP now. ${'blah '.repeat(1_000)}` });
    expect(res.status).toBe(202);
    const { queued } = (await res.json()) as { queued: string };
    expect(readFileSync(join(inbox, queued), 'utf8')).toContain('[… cut to 4,000 characters …]');
  });

  it('takes a quote mark in the sender name from the MacroDroid template', async () => {
    const raw = '{"channel":"whatsapp","sender":"Riya "Gudiya"","text":"Papa kal aa rahi hoon."}';
    expect((await fetch(url, { method: 'POST', headers: { authorization: `Bearer ${TOKEN}` }, body: raw })).status).toBe(202);
  });

  it('remembers a notification across a restart, so the family is not alerted twice', async () => {
    const msg = { channel: 'whatsapp', sender: 'Unknown', text: 'Bijli kat jayegi aaj raat, turant 9812345678 par call karo.' };
    expect((await post(msg)).status).toBe(202);
    const again = await startForwarder({ port: 0, host: '127.0.0.1', token: TOKEN, inboxDir: inbox });
    const url2 = `http://127.0.0.1:${(again.server.address() as AddressInfo).port}/forward`;
    const res = await fetch(url2, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${TOKEN}` }, body: JSON.stringify(msg) });
    again.server.close();
    expect(await res.json()).toEqual({ duplicate: true });
  });

  it('keeps the start and the end of a long forward, where the link and the fee usually are', async () => {
    const res = await post({ channel: 'whatsapp', sender: 'x', text: `${'Sarkari yojana ki jaankari. '.repeat(200)}Registration fee Rs 499 abhi bharo: http://pm-yojana.example.net/apply` });
    const { queued } = (await res.json()) as { queued: string };
    expect(readFileSync(join(inbox, queued), 'utf8')).toContain('http://pm-yojana.example.net/apply');
  });

  it('cuts a long group title to 80 characters instead of dropping the message', async () => {
    const res = await post({ channel: 'whatsapp', sender: `${'Very Long Family Group Name '.repeat(5)}(64 messages): Riya`, text: 'Papa dinner pe aa rahe ho na?' });
    expect(res.status).toBe(202);
    const { queued } = (await res.json()) as { queued: string };
    const from = /From: (.*)/.exec(readFileSync(join(inbox, queued), 'utf8'))![1]!;
    expect(from.startsWith('Riya (in Very Long Family')).toBe(true);
    expect(from.length).toBeLessThanOrEqual(80);
  });

  it('skips a photo or voice-note notification, which has no text to check', async () => {
    for (const text of ['📷 Sent a photo', 'Voice message', '🎤 Voice message (0:14)', 'Sticker']) {
      const res = await post({ channel: 'whatsapp', sender: 'Riya', text });
      expect(res.status).toBe(200);
      expect(await res.json()).toHaveProperty('skipped');
    }
  });

  it('will not start with a short token', () => {
    expect(() => startForwarder({ port: 0, host: '127.0.0.1', token: 'short', inboxDir: inbox })).toThrow(/at least 16/);
  });
});

describe('Instagram export', () => {
  const thread = JSON.stringify({
    participants: [{ name: 'Papa' }, { name: 'quick.loans.offer' }],
    messages: [
      { sender_name: 'quick.loans.offer', timestamp_ms: 3000, content: 'Pay the processing fee of Rs 2,000 today to release it.' },
      { sender_name: 'Papa', timestamp_ms: 2000, content: 'What loan?' },
      { sender_name: 'quick.loans.offer', timestamp_ms: 1000, content: Buffer.from('नमस्ते जी, आपका लोन पास हो गया है।', 'utf8').toString('latin1') },
    ],
  });

  it('recognises a DM thread and repairs the mangled Hindi text', () => {
    expect(isInstagramExport(thread)).toBe(true);
    expect(fixExportText(Buffer.from('नमस्ते', 'utf8').toString('latin1'))).toBe('नमस्ते');
    expect(fixExportText('plain English')).toBe('plain English');
  });

  it('splits the thread oldest first into what the other person sent', () => {
    const msgs = messagesFromInstagram(thread, 'ig', 'ig.json', 'Papa');
    expect(msgs.map(m => m.text)).toEqual(['नमस्ते जी, आपका लोन पास हो गया है।', 'Pay the processing fee of Rs 2,000 today to release it.']);
    expect(msgs.every(m => m.channel === 'instagram')).toBe(true);
    expect(decide(inspect(msgs[1]!, profile)).verdict).not.toBe('genuine');
  });

  it('keeps a shared link, drops reaction and attachment notices, and skips every name the person goes by', () => {
    const t = JSON.stringify({
      participants: [{ name: 'Ramesh Kumar' }, { name: 'crypto.mentor' }],
      messages: [
        { sender_name: 'crypto.mentor', timestamp_ms: 3, content: Buffer.from('Reacted ❤️ to your message', 'utf8').toString('latin1') },
        { sender_name: 'crypto.mentor', timestamp_ms: 2, content: 'crypto.mentor sent an attachment.', share: { link: 'https://bit.ly/3xGainz', share_text: 'Join VIP' } },
        { sender_name: 'Ramesh Kumar', timestamp_ms: 1, content: 'kaise?' },
      ],
    });
    const msgs = messagesFromInstagram(t, 'ig', 'ig.json', ['Papa', 'Ramesh Kumar']);
    expect(msgs).toHaveLength(1);
    expect(msgs[0]!.text).toBe('Join VIP\nhttps://bit.ly/3xGainz');
    expect(msgs[0]!.links.map(l => l.host)).toContain('bit.ly');
  });

  it('leaves files it does not recognise to the normal reader', () => {
    expect(isInstagramExport('{"tool":"web_search","results":[]}')).toBe(false);
    expect(readdirSync(inbox).length).toBeGreaterThan(0);
    expect(readFileSync(join(inbox, readdirSync(inbox).filter(f => !f.startsWith('.'))[0]!), 'utf8')).toMatch(/^Channel: whatsapp/);
  });
});
