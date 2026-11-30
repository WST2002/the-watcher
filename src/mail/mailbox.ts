import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ImapFlow } from 'imapflow';
import nodemailer from 'nodemailer';

export interface MailboxConfig {
  user: string;
  pass: string;
  imapHost: string;
  imapPort: number;
  smtpHost: string;
  smtpPort: number;
  /** IMAP folder scams are moved into. */
  quarantineFolder: string;
  /**
   * SMTP login to send alerts through instead of the person's own (MAILBOX_RELAY_USER / _PASS).
   * The sandbox needs it: Ethereal keeps mail in the account that sent it, so alerts are sent
   * through the trusted contact's sandbox account to land in their mailbox.
   */
  relay?: { user: string; pass: string };
}


/** A real mailbox from MAILBOX_* settings in .env (see `npm run sandbox`), or none. */
export function mailboxFromEnv(env: NodeJS.ProcessEnv = process.env): MailboxConfig | undefined {
  if (!env.MAILBOX_USER || !env.MAILBOX_PASS || !env.MAILBOX_IMAP_HOST) return undefined;
  return {
    user: env.MAILBOX_USER,
    pass: env.MAILBOX_PASS,
    imapHost: env.MAILBOX_IMAP_HOST,
    imapPort: Number(env.MAILBOX_IMAP_PORT ?? 993),
    smtpHost: env.MAILBOX_SMTP_HOST ?? env.MAILBOX_IMAP_HOST.replace(/^imap\./, 'smtp.'),
    smtpPort: Number(env.MAILBOX_SMTP_PORT ?? 587),
    quarantineFolder: env.MAILBOX_QUARANTINE_FOLDER ?? 'TheWatcher Quarantine',
    ...(env.MAILBOX_RELAY_USER && env.MAILBOX_RELAY_PASS ? { relay: { user: env.MAILBOX_RELAY_USER, pass: env.MAILBOX_RELAY_PASS } } : {}),
  };
}

const FILE = /^mail-(\d+)\.eml$/;

/** The IMAP uid behind a file that `fetchNew` wrote, if the message came from the mailbox. */
export function uidOf(fileName: string): number | undefined {
  const m = FILE.exec(fileName);
  return m ? Number(m[1]) : undefined;
}

/**
 * The person's real mailbox. New mail is copied into the watched folder so it goes through
 * exactly the same checks as any other message; scams are then moved out of the inbox on the
 * server, and alerts go out over SMTP.
 */
export class Mailbox {
  constructor(readonly cfg: MailboxConfig) {}

  /** Marks TheWatcher's own mail with a value only this install knows, so a stranger cannot copy the header to skip checking. */
  private get mark(): string {
    return createHash('sha256').update(`thewatcher:${this.cfg.user}:${this.cfg.pass}`).digest('hex').slice(0, 24);
  }

  private ownMail(source: Buffer): boolean {
    const raw = source.toString('utf8', 0, 16000);
    const end = raw.search(/\r?\n\r?\n/);
    // Headers only: a line in the body proves nothing.
    return new RegExp(`^X-TheWatcher: ${this.mark}\s*$`, 'im').test(end < 0 ? raw : raw.slice(0, end));
  }

  private client(): ImapFlow {
    const imap = new ImapFlow({
      host: this.cfg.imapHost,
      port: this.cfg.imapPort,
      secure: this.cfg.imapPort === 993,
      auth: { user: this.cfg.user, pass: this.cfg.pass },
      logger: false,
    });
    // A dropped connection must not take the agent down; the next round reconnects.
    imap.on('error', () => {});
    return imap;
  }

  /** Copies unread mail into `dir` as mail-<uid>.eml and marks it read. Returns the file names. */
  async fetchNew(dir: string): Promise<string[]> {
    const imap = this.client();
    await imap.connect();
    const files: string[] = [];
    try {
      const lock = await imap.getMailboxLock('INBOX');
      try {
        const uids = (await imap.search({ seen: false }, { uid: true })) || [];
        for (const uid of uids) {
          const msg = await imap.fetchOne(String(uid), { source: true }, { uid: true });
          if (!msg || !msg.source) continue;
          // Never check TheWatcher's own alerts as if they were new mail.
          if (this.ownMail(msg.source)) {
            await imap.messageFlagsAdd(String(uid), ['\\Seen'], { uid: true });
            continue;
          }
          const name = `mail-${uid}.eml`;
          writeFileSync(join(dir, name), msg.source);
          await imap.messageFlagsAdd(String(uid), ['\\Seen'], { uid: true });
          files.push(name);
        }
      } finally {
        lock.release();
      }
    } finally {
      await imap.logout();
    }
    return files;
  }

  /** Moves one message out of the inbox into the quarantine folder on the server. */
  async quarantine(uid: number): Promise<string> {
    const imap = this.client();
    await imap.connect();
    try {
      const folders = await imap.list();
      if (!folders.some(f => f.path === this.cfg.quarantineFolder)) await imap.mailboxCreate(this.cfg.quarantineFolder);
      const lock = await imap.getMailboxLock('INBOX');
      try {
        await imap.messageMove(String(uid), this.cfg.quarantineFolder, { uid: true });
      } finally {
        lock.release();
      }
    } finally {
      await imap.logout();
    }
    return this.cfg.quarantineFolder;
  }

  /** Sends one plain-text mail over SMTP. The caller has already checked the recipient. */
  async send(to: string, subject: string, text: string): Promise<string> {
    const via = this.cfg.relay ?? { user: this.cfg.user, pass: this.cfg.pass };
    const transport = nodemailer.createTransport({
      host: this.cfg.smtpHost,
      port: this.cfg.smtpPort,
      secure: this.cfg.smtpPort === 465,
      auth: via,
    });
    const info = await transport.sendMail({ from: `TheWatcher <${this.cfg.user}>`, to, subject, text, headers: { 'X-TheWatcher': this.mark } });
    return info.messageId;
  }
}
