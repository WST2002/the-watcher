import { mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { request } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { decide } from '../src/agent/verdict.js';
import { startDashboard, type Dashboard } from '../src/dashboard/server.js';
import { loadMessages } from '../src/inbox/loader.js';
import { inspect } from '../src/inspect/signals.js';
import type { Profile } from '../src/profile.js';

const profile: Profile = { personName: 'Papa', language: 'hi', contactName: 'Riya', contactAddress: 'riya@family.test', trustedDomains: [], trustedSenderIds: [] };
const root = mkdtempSync(join(tmpdir(), 'watcher-add-'));
const inbox = mkdtempSync(join(tmpdir(), 'watcher-add-inbox-'));
let d: Dashboard;
let started = false;

beforeAll(async () => {
  d = await startDashboard(0, root, new AbortController(), { demo: true, tour: true, inboxDir: inbox });
  void d.started.then(() => (started = true));
});
afterAll(() => {
  d.server.closeAllConnections();
  d.server.close();
});

const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  fetch(d.url + path, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });

describe('dashboard: tour and adding messages', () => {
  it('labels the demo and holds the run for the tour', async () => {
    const page = await (await fetch(d.url)).text();
    expect(page).toContain('made-up sample messages');
    expect(page).toContain('{"tour":true,"add":true,"mail":false}');
    expect(started).toBe(false);
  });

  it('refuses changes from another website', async () => {
    expect((await post('/start', {}, { origin: 'https://evil.example' })).status).toBe(403);
    expect((await post('/add', { channel: 'sms', sender: 'x', text: 'hi' }, { origin: 'https://evil.example' })).status).toBe(403);
    const form = await fetch(d.url + '/add', { method: 'POST', headers: { 'content-type': 'text/plain' }, body: '{}' });
    expect(form.status).toBe(403);
    // A plain cross-site POST (no preflight needed) must not switch the agent off either.
    const stop = await fetch(d.url + '/stop', { method: 'POST', headers: { origin: 'https://evil.example' } });
    expect(stop.status).toBe(403);
    expect(readdirSync(root)).not.toContain('KILL');
    expect(started).toBe(false);
  });

  it('survives artifact names that are not its own, and keeps serving', async () => {
    for (const kind of ['constructor', '__proto__', 'toString']) {
      expect((await fetch(`${d.url}/artifact?kind=${kind}&run=a&id=b`)).status).toBe(404);
    }
    expect((await fetch(d.url)).status).toBe(200);
  });

  it('refuses a request for another host name (DNS rebinding)', async () => {
    const status = await new Promise<number>(resolve =>
      request(`${d.url}/events`, { headers: { host: 'attacker.example' } }, res => {
        res.resume();
        resolve(res.statusCode ?? 0);
      }).end(),
    );
    expect(status).toBe(421);
  });

  it('answers 413 to a body over 1 MB instead of dropping the connection', async () => {
    const res = await post('/add', { channel: 'sms', sender: 'x', text: 'a'.repeat(1_100_000) });
    expect(res.status).toBe(413);
  });

  it('starts the run when the page says so, and stops showing the tour', async () => {
    expect((await post('/start', {}, { origin: d.url })).status).toBe(200);
    await new Promise(r => setTimeout(r, 10));
    expect(started).toBe(true);
    expect(await (await fetch(d.url)).text()).toContain('{"tour":false,"add":true,"mail":false}');
  });

  it('turns a pasted message into a file TheWatcher checks', async () => {
    const res = await post('/add', { channel: 'whatsapp', sender: '+91 00000 44444', text: 'Mummy mera phone kharab hai, naya number hai. 15,000 bhej do urgent, papa ko mat batana.' });
    expect(res.status).toBe(202);
    const { queued } = (await res.json()) as { queued: string };
    const [m] = await loadMessages(join(inbox, queued), profile);
    expect(m?.channel).toBe('whatsapp');
    expect(decide(inspect(m!, profile)).verdict).toBe('scam');
  });

  it('writes a pasted email as an email', async () => {
    const res = await post('/add', { channel: 'email', sender: 'kyc@sbi-update.invalid', text: 'Your account is blocked.\nUpdate KYC now.' });
    const { queued } = (await res.json()) as { queued: string };
    expect(queued).toMatch(/\.eml$/);
    const [m] = await loadMessages(join(inbox, queued), profile);
    expect(m?.channel).toBe('email');
    expect(m?.subject).toBe('Your account is blocked.');
  });

  it('accepts a dropped file of a known type only, under its own safe name', async () => {
    const ok = await post('/add', { file: '../../evil name.eml', content: 'From: a@b.test\r\nSubject: hi\r\n\r\nhello' });
    expect(ok.status).toBe(202);
    const { queued } = (await ok.json()) as { queued: string };
    expect(queued).toMatch(/^added-[0-9a-z]+-[0-9a-f]{6}\.eml$/);
    expect(readFileSync(join(inbox, queued), 'utf8')).toContain('hello');
    expect((await post('/add', { file: 'run.exe', content: 'MZ' })).status).toBe(400);
    expect((await post('/add', { channel: 'fax', sender: 'x', text: 'hi' })).status).toBe(400);
    expect(readdirSync(inbox).every(f => f.startsWith('added-'))).toBe(true);
  });
});
