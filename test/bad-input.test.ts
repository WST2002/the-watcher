import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { runInbox } from '../src/agent/run.js';
import type { Profile } from '../src/profile.js';

const profile: Profile = {
  personName: 'Papa', language: 'en', contactName: 'Riya', contactAddress: 'riya@family.test',
  trustedDomains: [], trustedSenderIds: [],
};

describe('bad input', () => {
  it('keeps going through empty, binary and broken files and still catches the scam after them', async () => {
    const box = mkdtempSync(join(tmpdir(), 'watcher-bad-'));
    writeFileSync(join(box, '01-empty.txt'), '');
    writeFileSync(join(box, '02-binary.eml'), Buffer.from([0, 255, 1, 254, 2, 253, 0, 0, 13, 10, 13, 10, 7]));
    writeFileSync(join(box, '03-no-body.eml'), 'From: <>\nSubject:\n');
    writeFileSync(join(box, '04-broken.html'), '<html><body><p style="display:none">never closed <a href="http://');
    writeFileSync(join(box, '05-scam.txt'), 'Channel: sms\nFrom: +91 00000 44444\n\nYour account will be blocked today. Share the OTP to stop it.');
    const out = mkdtempSync(join(tmpdir(), 'watcher-bad-out-'));

    const r = await runInbox({ inboxDir: box, runDir: out, profile });

    expect(r.killed).toBe(false);
    expect(r.outcomes).toHaveLength(5);
    expect(r.outcomes.at(-1)).toEqual(expect.objectContaining({ id: '05-scam', verdict: 'scam' }));
    const types = readFileSync(join(out, r.run, 'trace.jsonl'), 'utf8').trim().split('\n').map(l => (JSON.parse(l) as { type: string }).type);
    expect(types.at(-1)).toBe('run-end');
  });
});
