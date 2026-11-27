/**
 * Sets up a real, sandboxed mailbox for TheWatcher in one command.
 *
 *   npm run sandbox          create two Ethereal mailboxes (the protected person and the
 *                            trusted contact), save them to .env, and mail the demo inbox
 *                            to the person, as a forwarder app would
 *   npm run sandbox -- check show what is in the person's inbox and quarantine folder,
 *                            and which alerts the trusted contact received
 *
 * Ethereal (ethereal.email, run by the Nodemailer project) is a real SMTP and IMAP service
 * that captures mail and never delivers it, so nothing reaches a real person.
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { ImapFlow } from 'imapflow';
import nodemailer from 'nodemailer';

interface EtherealAccount {
  user: string;
  pass: string;
  smtp: { host: string; port: number };
  imap: { host: string; port: number };
}

async function createAccount(): Promise<EtherealAccount> {
  const res = await fetch('https://api.nodemailer.com/user', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ requestor: 'the-watcher', version: '0.1.0' }),
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) throw new Error(`Could not create an Ethereal mailbox (HTTP ${res.status}): try again in a minute`);
  return (await res.json()) as EtherealAccount;
}

function setEnv(path: string, values: Record<string, string>): void {
  const lines = existsSync(path) ? readFileSync(path, 'utf8').split(/\r?\n/).filter(l => l && !Object.keys(values).some(k => l.startsWith(`${k}=`))) : [];
  writeFileSync(path, `${[...lines, ...Object.entries(values).map(([k, v]) => `${k}=${v}`)].join('\n')}\n`);
}

/** Turns one demo inbox file into a raw email, the way an SMS or WhatsApp forwarder would. */
function asEmail(file: string, to: string): string | undefined {
  const raw = readFileSync(file, 'utf8');
  if (extname(file) === '.eml') return raw.replace(/^To:.*$/m, `To: ${to}`);
  const head = /^Channel:\s*(sms|whatsapp)\s*\nFrom:\s*(.+)\n(?:Date:.*\n)?\n([\s\S]*)$/i.exec(raw.replace(/\r\n/g, '\n'));
  if (!head) return undefined;
  const [, channel, sender, body] = head;
  return [
    `From: Forwarder <forwarder@watcher.test>`,
    `To: ${to}`,
    `Subject: ${channel!.toUpperCase()} from ${sender!.trim()}`,
    `X-Watcher-Channel: ${channel!.toLowerCase()}`,
    `X-Watcher-Sender: ${sender!.trim()}`,
    'Content-Type: text/plain; charset=utf-8',
    '',
    body!.trim(),
    '',
  ].join('\r\n');
}

async function setup(root: string): Promise<void> {
  const person = await createAccount();
  const contact = await createAccount();
  setEnv(join(root, '.env'), {
    MAILBOX_USER: person.user,
    MAILBOX_PASS: person.pass,
    MAILBOX_IMAP_HOST: person.imap.host,
    MAILBOX_IMAP_PORT: String(person.imap.port),
    MAILBOX_SMTP_HOST: person.smtp.host,
    MAILBOX_SMTP_PORT: String(person.smtp.port),
    WATCHER_CONTACT_ADDRESS: contact.user,
    CONTACT_MAILBOX_PASS: contact.pass,
    MAILBOX_RELAY_USER: contact.user,
    MAILBOX_RELAY_PASS: contact.pass,
  });
  const smtp = nodemailer.createTransport({ host: person.smtp.host, port: person.smtp.port, auth: { user: person.user, pass: person.pass } });
  const demo = join(root, 'demo', 'inbox');
  let sent = 0;
  for (const f of readdirSync(demo).sort()) {
    const raw = asEmail(join(demo, f), person.user);
    if (!raw) continue;
    await smtp.sendMail({ envelope: { from: person.user, to: person.user }, raw });
    sent++;
  }
  console.log(`Protected person's mailbox: ${person.user}`);
  console.log(`Trusted contact's mailbox:  ${contact.user}`);
  console.log(`Mailed ${sent} demo messages to the person. Saved both mailboxes to .env.`);
  console.log('Next: npm run watch -- --mailbox   (or npm start -- --mailbox), then npm run sandbox -- check');
}

async function list(user: string, pass: string, host: string, folders: string[]): Promise<void> {
  const imap = new ImapFlow({ host, port: 993, secure: true, auth: { user, pass }, logger: false });
  await imap.connect();
  try {
    for (const folder of folders) {
      if (!(await imap.list()).some(f => f.path === folder)) {
        console.log(`  ${folder}: (none yet)`);
        continue;
      }
      const lock = await imap.getMailboxLock(folder);
      try {
        const subjects: string[] = [];
        for await (const m of imap.fetch('1:*', { envelope: true })) subjects.push(m.envelope?.subject ?? '(no subject)');
        console.log(`  ${folder}: ${subjects.length} message(s)`);
        for (const s of subjects) console.log(`    - ${s}`);
      } finally {
        lock.release();
      }
    }
  } finally {
    await imap.logout();
  }
}

async function check(root: string): Promise<void> {
  try {
    process.loadEnvFile(join(root, '.env'));
  } catch {
    // Reported below.
  }
  const e = process.env;
  if (!e.MAILBOX_USER || !e.MAILBOX_PASS || !e.WATCHER_CONTACT_ADDRESS || !e.CONTACT_MAILBOX_PASS) {
    throw new Error('No sandbox mailboxes in .env: run "npm run sandbox" first');
  }
  console.log(`Protected person (${e.MAILBOX_USER}):`);
  await list(e.MAILBOX_USER, e.MAILBOX_PASS, e.MAILBOX_IMAP_HOST ?? 'imap.ethereal.email', ['INBOX', e.MAILBOX_QUARANTINE_FOLDER ?? 'TheWatcher Quarantine']);
  console.log(`Trusted contact (${e.WATCHER_CONTACT_ADDRESS}):`);
  await list(e.WATCHER_CONTACT_ADDRESS, e.CONTACT_MAILBOX_PASS, e.MAILBOX_IMAP_HOST ?? 'imap.ethereal.email', ['INBOX']);
}

const root = process.cwd();
await (process.argv[2] === 'check' ? check(root) : setup(root));
