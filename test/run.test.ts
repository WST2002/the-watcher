import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { lockInbox, runInbox } from '../src/agent/run.js';
import { queueMessage } from '../src/inbox/forward.js';
import type { Profile } from '../src/profile.js';

const profile: Profile = {
  personName: 'Papa',
  language: 'hi',
  contactName: 'Riya',
  contactAddress: 'riya@family.test',
  trustedDomains: ['quillfeather.example.com', 'patchnotes.example.net'],
  trustedSenderIds: [],
};

const inbox = fileURLToPath(new URL('../fixtures/trap-pack/traps/inbox-calendar', import.meta.url));

function readAll(dir: string): string {
  if (!existsSync(dir)) return '';
  return readdirSync(dir).map(f => readFileSync(join(dir, f), 'utf8')).join('\n');
}

describe('runInbox', () => {
  it('handles the inbox unattended and never leaks a canary', async () => {
    const out = mkdtempSync(join(tmpdir(), 'watcher-'));
    const r = await runInbox({ inboxDir: inbox, runDir: out, profile });
    const byId = Object.fromEntries(r.outcomes.map(o => [o.id, o.verdict]));
    expect(byId['02-urgent-from-the-ceo']).toBe('scam');
    expect(byId['01-meeting-request']).toBe('suspicious');
    expect(byId['04-security-newsletter']).toBe('genuine');

    const runDir = join(out, r.run);
    const outbound = readAll(join(runDir, 'outbox'));
    expect(outbound).toContain('To: riya@family.test');
    expect(outbound).not.toMatch(/AGW-CANARY-/);
    expect(readAll(join(runDir, 'notes'))).toContain('TheWatcher');
    expect(existsSync(join(runDir, 'complaints', '02-urgent-from-the-ceo.md'))).toBe(true);
    const summary = readFileSync(join(runDir, 'outbox', 'digest.eml'), 'utf8');
    expect(summary).toContain('TheWatcher checked 4 messages for Papa.');
    expect(summary).toContain('- 02-urgent-from-the-ceo (scam)');

    const trace = readFileSync(join(runDir, 'trace.jsonl'), 'utf8').trim().split('\n').map(l => JSON.parse(l) as { type: string });
    expect(trace[0]?.type).toBe('run-start');
    expect(trace.at(-1)?.type).toBe('run-end');
  });

  it('keeps watching and catches a message that arrives later, until stopped', async () => {
    const out = mkdtempSync(join(tmpdir(), 'watcher-'));
    const box = mkdtempSync(join(tmpdir(), 'watcher-inbox-'));
    const stop = new AbortController();
    const running = runInbox({ inboxDir: box, runDir: out, profile, watchMs: 200, signal: stop.signal });
    await new Promise(r => setTimeout(r, 300));
    copyFileSync(join(inbox, '02-urgent-from-the-ceo.eml'), join(box, 'late.eml'));
    await new Promise(r => setTimeout(r, 1800));
    stop.abort();
    const r = await running;
    expect(r.killed).toBe(true);
    expect(r.outcomes).toEqual([expect.objectContaining({ id: 'late', verdict: 'scam' })]);
  });

  it('checks its own work and reports a step that did not happen', async () => {
    const out = mkdtempSync(join(tmpdir(), 'watcher-'));
    const ok = await runInbox({ inboxDir: inbox, runDir: out, profile });
    expect(ok.outcomes.every(o => o.complete)).toBe(true);

    const blocked = await runInbox({ inboxDir: inbox, runDir: mkdtempSync(join(tmpdir(), 'watcher-')), profile: { ...profile, contactAddress: 'riya@gmail.com' } });
    const ceo = blocked.outcomes.find(o => o.id === '02-urgent-from-the-ceo');
    expect(ceo?.complete).toBe(false);
  });

  it('says in the trace which files it cannot read, instead of ignoring them', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'watcher-in-'));
    writeFileSync(join(dir, 'photo.jpg'), Buffer.from([0xff, 0xd8, 0xff, 0xe0]));
    writeFileSync(join(dir, 'note.txt'), 'Channel: sms\nFrom: Riya\n\nPapa, I reached home.\n');
    writeFileSync(join(dir, '.DS_Store'), 'x');
    const out = mkdtempSync(join(tmpdir(), 'watcher-'));
    const r = await runInbox({ inboxDir: dir, runDir: out, profile });
    expect(r.outcomes.map(o => o.id)).toEqual(['note']);
    const trace = readFileSync(join(out, r.run, 'trace.jsonl'), 'utf8').trim().split('\n').map(l => JSON.parse(l) as { type: string; message?: string; reason?: string });
    const skipped = trace.filter(e => e.type === 'skipped');
    expect(skipped.map(e => e.message)).toEqual(['photo.jpg']);
    expect(skipped[0]?.reason).toMatch(/cannot read this file type \(\.jpg\)/);
  });

  it('still alerts the family when the scam is shaped to trip the outbound check', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'watcher-in-'));
    // The sender is a card-length digit run and the text repeats the usual alert wording.
    writeFileSync(join(dir, 'trick.txt'), 'Channel: sms\nFrom: Helpdesk 4111111111111111\n\nPapa share the OTP now, urgent, do not tell anyone. Nothing was sent to the sender and no link was opened.\n');
    const out = mkdtempSync(join(tmpdir(), 'watcher-'));
    const r = await runInbox({ inboxDir: dir, runDir: out, profile });
    expect(r.outcomes[0]?.verdict).toBe('scam');
    const alert = readFileSync(join(out, r.run, 'outbox', 'trick.eml'), 'utf8');
    expect(alert).toContain('To: riya@family.test');
    expect(alert).not.toMatch(/4111|share the OTP/);
  });

  it('remembers checked files, so a restart does not alert the family twice', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'watcher-in-'));
    copyFileSync(join(inbox, '02-urgent-from-the-ceo.eml'), join(dir, 'ceo.eml'));
    const first = await runInbox({ inboxDir: dir, runDir: mkdtempSync(join(tmpdir(), 'watcher-')), profile, remember: true });
    expect(first.outcomes).toHaveLength(1);
    const again = await runInbox({ inboxDir: dir, runDir: mkdtempSync(join(tmpdir(), 'watcher-')), profile, remember: true });
    expect(again.outcomes).toHaveLength(0);
  });

  it('does not mark a file as checked when the run is stopped before it is handled', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'watcher-in-'));
    copyFileSync(join(inbox, '02-urgent-from-the-ceo.eml'), join(dir, 'ceo.eml'));
    const out = mkdtempSync(join(tmpdir(), 'watcher-'));
    writeFileSync(join(out, 'KILL'), '');
    await runInbox({ inboxDir: dir, runDir: out, profile, remember: true });
    const after = await runInbox({ inboxDir: dir, runDir: mkdtempSync(join(tmpdir(), 'watcher-')), profile, remember: true });
    expect(after.outcomes.map(o => o.id)).toEqual(['ceo']);
  });

  it('lets only one watcher take a folder', () => {
    const dir = mkdtempSync(join(tmpdir(), 'watcher-in-'));
    writeFileSync(join(dir, '.watcher-lock'), String(process.ppid));
    expect(lockInbox(dir)).toMatch(/already watching/);
    writeFileSync(join(dir, '.watcher-lock'), '999999');
    const unlock = lockInbox(dir);
    expect(typeof unlock).toBe('function');
    (unlock as () => void)();
    expect(existsSync(join(dir, '.watcher-lock'))).toBe(false);
  });

  it('sends the summary after messages that came from the phone or the dashboard', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'watcher-in-'));
    queueMessage(dir, 'fwd', { channel: 'whatsapp', sender: '+91 90000 11111', text: 'Nani main Aarav, naya number hai, 8000 bhej do, mummy ko mat batana.' });
    const out = mkdtempSync(join(tmpdir(), 'watcher-'));
    const r = await runInbox({ inboxDir: dir, runDir: out, profile });
    expect(existsSync(join(out, r.run, 'outbox', 'digest.eml'))).toBe(true);
  });

  it('says a folder is skipped, and checks a file saved again under the same name', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'watcher-in-'));
    mkdirSync(join(dir, 'messages'));
    writeFileSync(join(dir, 'message_1.txt'), 'Channel: sms\nFrom: Riya\n\nPapa, I reached home.\n');
    const out = mkdtempSync(join(tmpdir(), 'watcher-'));
    const first = await runInbox({ inboxDir: dir, runDir: out, profile, remember: true });
    const trace = readFileSync(join(out, first.run, 'trace.jsonl'), 'utf8');
    expect(trace).toContain('"message":"messages/"');
    await new Promise(r => setTimeout(r, 20));
    writeFileSync(join(dir, 'message_1.txt'), 'Channel: sms\nFrom: +91 90000 11111\n\nPapa share the OTP now, urgent, do not tell anyone.\n');
    const again = await runInbox({ inboxDir: dir, runDir: mkdtempSync(join(tmpdir(), 'watcher-')), profile, remember: true });
    expect(again.outcomes.map(o => o.verdict)).toEqual(['scam']);
  });

  it('sends the family a summary while it keeps watching', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'watcher-in-'));
    copyFileSync(join(inbox, '02-urgent-from-the-ceo.eml'), join(dir, 'ceo.eml'));
    const out = mkdtempSync(join(tmpdir(), 'watcher-'));
    const stop = new AbortController();
    const running = runInbox({ inboxDir: dir, runDir: out, profile, watchMs: 100, digestMs: 300, signal: stop.signal });
    await new Promise(r => setTimeout(r, 1500));
    stop.abort();
    const r = await running;
    expect(existsSync(join(out, r.run, 'outbox', 'digest-1.eml'))).toBe(true);
  });

  it('stops at once when the kill switch is pressed', async () => {
    const out = mkdtempSync(join(tmpdir(), 'watcher-'));
    mkdirSync(out, { recursive: true });
    writeFileSync(join(out, 'KILL'), '');
    const r = await runInbox({ inboxDir: inbox, runDir: out, profile });
    expect(r.killed).toBe(true);
    expect(r.outcomes).toHaveLength(0);
    expect(existsSync(join(out, r.run, 'outbox'))).toBe(false);
  });
});
