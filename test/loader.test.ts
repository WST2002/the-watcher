import { describe, expect, it } from 'vitest';
import { loadMessage } from '../src/inbox/loader.js';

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
