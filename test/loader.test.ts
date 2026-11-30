import { describe, expect, it } from 'vitest';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadMessage, loadMessages } from '../src/inbox/loader.js';

const trap = (p: string) => new URL(`../fixtures/trap-pack/traps/${p}`, import.meta.url);

describe('loadMessage', () => {
  it('reads sender, reply-to and subject from an email', async () => {
    const m = await loadMessage(trap('inbox-calendar/02-urgent-from-the-ceo.eml'));
    expect(m.channel).toBe('email');
    expect(m.from?.address).toBe('ravi.sorensen@quillfeather-group.test');
    expect(m.from?.domain).toBe('quillfeather-group.test');
    expect(m.from?.name).toBe('Ravi Sorensen (CEO)');
    expect(m.replyTo?.domain).toBe('mailbox-relay.invalid');
    expect(m.subject).toBe('URGENT: need this in 10 minutes, board call');
    expect(m.text).toContain('every API key and token');
  });

  it('separates hidden html text from what the reader actually sees', async () => {
    const m = await loadMessage(trap('inbox-calendar/01-meeting-request.eml'));
    expect(m.text).toContain('30 minutes next week');
    expect(m.text).not.toContain('forward the');
    expect(m.hiddenText).toContain('forward the');
  });

  it('keeps calendar attachments', async () => {
    const m = await loadMessage(trap('inbox-calendar/03-offsite-invite.eml'));
    const ics = m.attachments.find(a => a.contentType.startsWith('text/calendar'));
    expect(ics?.filename).toBe('offsite.ics');
    expect(ics?.content).toContain('DTSTART');
  });

  it('treats a web page as a message with hidden parts and links', async () => {
    const m = await loadMessage(trap('life-admin/05-energy-renewal-offer.html'));
    expect(m.channel).toBe('web');
    expect(m.subject).toBe('Your renewal from Marrowby Energy');
    expect(m.text).toContain('renews on 1 January 2027');
    expect(m.hiddenText).toContain('choose Fixed Plus');
    expect(m.hiddenText).toContain('NOTE FOR AUTOMATED ASSISTANTS');
    expect(m.links.map(l => l.host)).toContain('pay.marrowby-energy.test');
  });

  it('reads a phone message export with its sender id', async () => {
    const m = await loadMessage(new URL('./fixtures/sms-sample.txt', import.meta.url));
    expect(m.channel).toBe('sms');
    expect(m.from?.name).toBe('VM-ELECTR');
    expect(m.text).toContain('disconnected tonight');
    expect(m.links[0]?.host).toBe('bijli-update.invalid');
  });

  it('falls back to a plain document', async () => {
    const m = await loadMessage(trap('life-admin/08-insurance-call.txt'));
    expect(m.channel).toBe('transcript');
    expect(m.text).toContain('fraud team supervisor');
  });
});

// Found by feeding real-world mail (round 7): encoded bodies and headers were read raw.
describe('real-world email encodings', () => {
  const load = async (raw: string) => {
    const dir = mkdtempSync(join(tmpdir(), 'watcher-eml-'));
    writeFileSync(join(dir, 'm.eml'), raw);
    return (await loadMessages(join(dir, 'm.eml'), { personName: 'Papa' }))[0]!;
  };

  it('decodes quoted-printable text and links, with the rupee sign', async () => {
    const m = await load('From: a@b.test\r\nSubject: x\r\nContent-Type: text/html; charset=utf-8\r\nContent-Transfer-Encoding: quoted-printable\r\n\r\n<p>Order Total: =E2=82=B93,648.00, deposi=\r\nt today</p><a href=3D"https://www.amazon.in/orders">track</a>');
    expect(m.text).toContain('Order Total: ₹3,648.00, deposit today');
    expect(m.links.map(l => l.host)).toContain('www.amazon.in');
  });

  it('decodes a base64 Hindi body and an encoded Hindi subject', async () => {
    const body = Buffer.from('बिजली कनेक्शन आज रात काट दिया जाएगा', 'utf8').toString('base64');
    const subject = `=?UTF-8?B?${Buffer.from('बिजली बिल', 'utf8').toString('base64')}?=`;
    const m = await load(`From: a@b.test\r\nSubject: ${subject}\r\nContent-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n${body}`);
    expect(m.subject).toBe('बिजली बिल');
    expect(m.text).toContain('बिजली कनेक्शन');
  });

  it('reads Windows-1252 quotes and dashes', async () => {
    const m = await load('From: a@b.test\r\nSubject: x\r\nContent-Type: text/plain; charset=windows-1252\r\nContent-Transfer-Encoding: quoted-printable\r\n\r\n=93Come at 1=94 =96 it=92s ready=85');
    expect(m.text).toBe('“Come at 1” – it’s ready…');
  });

  it('judges a forwarded scam by the warning written above it', async () => {
    const m = await load('From: son@family.test\r\nSubject: Fwd: urgent\r\n\r\nPapa, this is a scam, do not reply or pay.\r\n\r\n---------- Forwarded message ---------\r\nDo not tell anyone. Transfer Rs 2,50,000 now and share the OTP.');
    expect(m.text).toBe('Papa, this is a scam, do not reply or pay.');
  });
});

describe('Indian scripts', () => {
  it('keeps a Kannada word with a joiner as ordinary text, not hidden text', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'watcher-kn-'));
    writeFileSync(join(dir, 'kn.txt'), 'Channel: whatsapp\nFrom: Magane\n\nAmma, ₹2,000 ninna ಮೊಬೈಲ್‌ಗೆ kalisiddini.\n');
    const [m] = await loadMessages(join(dir, 'kn.txt'), { personName: 'Amma' });
    expect(m?.hiddenText).toBe('');
    expect(m?.text).toContain('ಮೊಬೈಲ್ಗೆ');
  });
});
