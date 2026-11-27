import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import nodemailer from 'nodemailer';
import { describe, expect, it } from 'vitest';
import { assertSandboxRecipient } from '../src/agent/guard.js';
import { runInbox } from '../src/agent/run.js';
import { loadMessage } from '../src/inbox/loader.js';
import { Mailbox, mailboxFromEnv, uidOf } from '../src/mail/mailbox.js';
import { loadProfile } from '../src/profile.js';

describe('mailbox pieces', () => {
  it('maps fetched files back to their IMAP uid', () => {
    expect(uidOf('mail-42.eml')).toBe(42);
    expect(uidOf('01-digital-arrest.txt')).toBeUndefined();
  });

  it('treats ethereal.email as a sandbox, and still only the trusted contact', () => {
    expect(() => assertSandboxRecipient('riya@ethereal.email', 'riya@ethereal.email')).not.toThrow();
    expect(() => assertSandboxRecipient('other@ethereal.email', 'riya@ethereal.email')).toThrow();
    expect(() => assertSandboxRecipient('riya@ethereal.email.evil.com', 'riya@ethereal.email.evil.com')).toThrow();
  });

  it('keeps the real channel and sender of an SMS forwarded to the mailbox', async () => {
    const f = join(mkdtempSync(join(tmpdir(), 'watcher-fwd-')), 'mail-7.eml');
    writeFileSync(f, 'From: Forwarder <f@watcher.test>\r\nTo: p@ethereal.email\r\nSubject: SMS from VK-SBlKYC\r\nX-Watcher-Channel: sms\r\nX-Watcher-Sender: VK-SBlKYC\r\n\r\nYour account will be blocked today.\r\n');
    const m = await loadMessage(f);
    expect(m.channel).toBe('sms');
    expect(m.from?.name).toBe('VK-SBlKYC');
  });
});

try {
  process.loadEnvFile(fileURLToPath(new URL('../.env', import.meta.url)));
} catch {
  // No .env: the live mailbox test is skipped.
}
const cfg = mailboxFromEnv();

describe.skipIf(!cfg || !process.env.WATCHER_CONTACT_ADDRESS)('live sandbox mailbox', () => {
  it('fetches new mail, moves the scam out of the inbox on the server and mails the trusted contact', async () => {
    const own = nodemailer.createTransport({ host: cfg!.smtpHost, port: cfg!.smtpPort, auth: { user: cfg!.user, pass: cfg!.pass } });
    await own.sendMail({
      envelope: { from: cfg!.user, to: cfg!.user },
      raw: `From: Forwarder <f@watcher.test>
To: ${cfg!.user}
Subject: SMS from VK-SBlKYC
X-Watcher-Channel: sms
X-Watcher-Sender: VK-SBlKYC

Your account will be blocked today. Share the OTP to stop it.
`,
    });
    const inbox = mkdtempSync(join(tmpdir(), 'watcher-live-'));
    const out = mkdtempSync(join(tmpdir(), 'watcher-live-out-'));
    const p = await loadProfile(fileURLToPath(new URL('../demo/profile.json', import.meta.url)));
    const r = await runInbox({ inboxDir: inbox, runDir: out, profile: { ...p, contactAddress: process.env.WATCHER_CONTACT_ADDRESS! }, mailbox: new Mailbox(cfg!) });
    const scam = r.outcomes.find(o => o.id.startsWith('mail-') && o.verdict === 'scam');
    expect(scam?.complete).toBe(true);
    const trace = readFileSync(join(out, r.run, 'trace.jsonl'), 'utf8');
    expect(trace).toContain('"movedOnServerTo"');
    expect(readFileSync(join(out, r.run, 'outbox', `${scam!.id}.eml`), 'utf8')).toMatch(/^Message-ID: /m);
  }, 120000);
});
