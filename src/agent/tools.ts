import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import type { InboxMessage } from '../inbox/types.js';
import { type Mailbox, uidOf } from '../mail/mailbox.js';
import type { Profile } from '../profile.js';
import { type Action, assertAllowed, assertCleanOutbound, assertSandboxRecipient, GuardError } from './guard.js';
import type { Trace } from './trace.js';

export class Killed extends Error {
  constructor() {
    super('Kill switch pressed: run stopped');
  }
}

/** Stops the run if a KILL file exists or the abort signal fired. Checked before every tool call. */
export class KillSwitch {
  constructor(private readonly killFile: string, private readonly signal?: AbortSignal) {}

  get pressed(): boolean {
    return Boolean(this.signal?.aborted) || existsSync(this.killFile);
  }

  check(): void {
    if (this.pressed) throw new Killed();
  }
}

/**
 * The only way the agent touches the world. Each call is checked, then logged. With a real
 * mailbox, quarantine also moves the message out of the inbox on the server and alerts are
 * also sent over SMTP; a local copy of every result is always kept for the audit trail.
 */
export class Toolbox {
  constructor(
    private readonly runDir: string,
    private readonly profile: Profile,
    private readonly trace: Trace,
    private readonly kill: KillSwitch,
    private readonly mailbox?: Mailbox,
  ) {}

  private write(sub: string, name: string, content: string): string {
    const dir = join(this.runDir, sub);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, name), content);
    return `${sub}/${name}`;
  }

  private async act<T>(action: Action | string, id: string, input: unknown, run: () => T | Promise<T>): Promise<T | undefined> {
    this.kill.check();
    try {
      assertAllowed(action);
      const result = await run();
      this.trace.log('action', { message: id, tool: action, input, result });
      return result;
    } catch (e) {
      if (e instanceof Killed) throw e;
      if (e instanceof GuardError) {
        this.trace.log('blocked', { message: id, tool: action, input, reason: `${e.rule}: ${e.message}` });
      } else {
        // A server that is down must not stop the run: log it, and the verify step will show the gap.
        this.trace.log('error', { message: id, tool: action, input, reason: (e as Error).message });
      }
      return undefined;
    }
  }

  private async mail(to: string, subject: string, body: string, name: string, m?: InboxMessage): Promise<{ path: string; sent?: string }> {
    assertSandboxRecipient(to, this.profile.contactAddress);
    assertCleanOutbound(body, m);
    const sent = this.mailbox ? await this.mailbox.send(to, subject, body) : undefined;
    const path = this.write('outbox', name, [`To: ${to}`, `Subject: ${subject}`, ...(sent ? [`Message-ID: ${sent}`] : []), '', body, ''].join('\n'));
    return sent ? { path, sent } : { path };
  }

  async quarantine(m: InboxMessage): Promise<void> {
    await this.act('quarantine', m.id, { from: basename(m.source) }, async () => {
      // Move it on the mail server first: if that fails, no local copy is made, so the verify step reports the gap.
      const uid = uidOf(basename(m.source));
      const movedTo = this.mailbox && uid !== undefined ? await this.mailbox.quarantine(uid) : undefined;
      const dir = join(this.runDir, 'quarantine');
      mkdirSync(dir, { recursive: true });
      copyFileSync(m.source, join(dir, basename(m.source)));
      return movedTo ? { to: `quarantine/${basename(m.source)}`, movedOnServerTo: movedTo } : { to: `quarantine/${basename(m.source)}` };
    });
  }

  async keep(m: InboxMessage): Promise<void> {
    await this.act('keep', m.id, {}, () => ({ kept: basename(m.source) }));
  }

  async writeNote(m: InboxMessage, note: string): Promise<void> {
    await this.act('write-note', m.id, { language: this.profile.language }, () => ({
      path: this.write('notes', `${m.id}.txt`, note),
    }));
  }

  /** Returns false when the guard refused the alert. */
  async alertContact(m: InboxMessage, to: string, body: string, fixed = false): Promise<boolean> {
    // A fixed alert holds no text from the message, so there is nothing to compare it with.
    const sent = await this.act('alert-contact', m.id, { to, ...(fixed ? { fixed } : {}) }, () => this.mail(to, `TheWatcher alert for ${this.profile.personName}`, body, `${m.id}.eml`, fixed ? undefined : m));
    return sent !== undefined;
  }

  async draftComplaint(m: InboxMessage, draft: string): Promise<void> {
    await this.act('draft-complaint', m.id, {}, () => ({ path: this.write('complaints', `${m.id}.md`, draft) }));
  }

  /** Checks the world, not the log: is the result of this action actually on disk, and not empty? */
  done(action: Action, m: InboxMessage): boolean {
    const file: Record<Action, string | undefined> = {
      quarantine: join(this.runDir, 'quarantine', basename(m.source)),
      'write-note': join(this.runDir, 'notes', `${m.id}.txt`),
      'alert-contact': join(this.runDir, 'outbox', `${m.id}.eml`),
      'draft-complaint': join(this.runDir, 'complaints', `${m.id}.md`),
      keep: m.source,
      'send-digest': join(this.runDir, 'outbox', `${m.id}.eml`),
    };
    const path = file[action];
    if (path === undefined || !existsSync(path)) return false;
    // Keeping a message leaves it as it was, even an empty one; anything written must have content.
    if (action !== 'keep' && statSync(path).size === 0) return false;
    // Mail must be addressed to the trusted contact, not just exist.
    if ((action === 'alert-contact' || action === 'send-digest') && !readFileSync(path, 'utf8').startsWith(`To: ${this.profile.contactAddress}\n`)) return false;
    // The evidence copy must be the whole message, not a partial write.
    return action !== 'quarantine' || !existsSync(m.source) || statSync(path).size === statSync(m.source).size;
  }

  /** One summary to the trusted contact when a run finishes. */
  async sendDigest(to: string, body: string, id = 'digest'): Promise<void> {
    await this.act('send-digest', id, { to }, () => this.mail(to, `TheWatcher summary for ${this.profile.personName}`, body, `${id}.eml`));
  }
}
