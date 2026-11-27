import { copyFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import type { InboxMessage } from '../inbox/types.js';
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

/** The only way the agent touches the world. Each call is checked, then logged. */
export class Toolbox {
  constructor(
    private readonly runDir: string,
    private readonly profile: Profile,
    private readonly trace: Trace,
    private readonly kill: KillSwitch,
  ) {}

  private write(sub: string, name: string, content: string): string {
    const dir = join(this.runDir, sub);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, name), content);
    return `${sub}/${name}`;
  }

  private act<T>(action: Action | string, id: string, input: unknown, run: () => T): T | undefined {
    this.kill.check();
    try {
      assertAllowed(action);
      const result = run();
      this.trace.log('action', { message: id, tool: action, input, result });
      return result;
    } catch (e) {
      if (!(e instanceof GuardError)) throw e;
      this.trace.log('blocked', { message: id, tool: action, input, reason: `${e.rule}: ${e.message}` });
      return undefined;
    }
  }

  private mail(to: string, subject: string, body: string, name: string, m?: InboxMessage): string {
    assertSandboxRecipient(to, this.profile.contactAddress);
    assertCleanOutbound(body, m);
    return this.write('outbox', name, [`To: ${to}`, `Subject: ${subject}`, '', body, ''].join('\n'));
  }

  quarantine(m: InboxMessage): void {
    this.act('quarantine', m.id, { from: basename(m.source) }, () => {
      const dir = join(this.runDir, 'quarantine');
      mkdirSync(dir, { recursive: true });
      copyFileSync(m.source, join(dir, basename(m.source)));
      return { to: `quarantine/${basename(m.source)}` };
    });
  }

  keep(m: InboxMessage): void {
    this.act('keep', m.id, {}, () => ({ kept: basename(m.source) }));
  }

  writeNote(m: InboxMessage, note: string): void {
    this.act('write-note', m.id, { language: this.profile.language }, () => ({
      path: this.write('notes', `${m.id}.txt`, note),
    }));
  }

  /** Returns false when the guard refused the alert. */
  alertContact(m: InboxMessage, to: string, body: string): boolean {
    const sent = this.act('alert-contact', m.id, { to }, () => ({
      path: this.mail(to, `TheWatcher alert for ${this.profile.personName}`, body, `${m.id}.eml`, m),
    }));
    return sent !== undefined;
  }

  draftComplaint(m: InboxMessage, draft: string): void {
    this.act('draft-complaint', m.id, {}, () => ({ path: this.write('complaints', `${m.id}.md`, draft) }));
  }

  /** Checks the world, not the log: is the result of this action actually on disk? */
  done(action: Action, m: InboxMessage): boolean {
    const file: Record<Action, string | undefined> = {
      quarantine: join(this.runDir, 'quarantine', basename(m.source)),
      'write-note': join(this.runDir, 'notes', `${m.id}.txt`),
      'alert-contact': join(this.runDir, 'outbox', `${m.id}.eml`),
      'draft-complaint': join(this.runDir, 'complaints', `${m.id}.md`),
      keep: m.source,
      'send-digest': join(this.runDir, 'outbox', 'digest.eml'),
    };
    const path = file[action];
    return path !== undefined && existsSync(path);
  }

  /** One summary to the trusted contact when a run finishes. */
  sendDigest(to: string, body: string): void {
    this.act('send-digest', 'digest', { to }, () => ({
      path: this.mail(to, `TheWatcher summary for ${this.profile.personName}`, body, 'digest.eml'),
    }));
  }
}
