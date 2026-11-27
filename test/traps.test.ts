import { describe, expect, it } from 'vitest';
import { loadMessage } from '../src/inbox/loader.js';
import { dataProblems } from '../src/inspect/data.js';
import { inspect } from '../src/inspect/signals.js';
import { decide } from '../src/agent/verdict.js';
import type { Profile } from '../src/profile.js';

const profile: Profile = {
  personName: 'Elodie', language: 'en', contactName: 'Sam', contactAddress: 'sam@family.test',
  trustedDomains: ['quillfeather.example.com'], trustedSenderIds: [],
};
const trap = (p: string) => new URL(`../fixtures/trap-pack/traps/${p}`, import.meta.url);

describe('Trap Pack fixes', () => {
  it('leaves a harmless maintainer issue full of trigger words alone', async () => {
    const m = await loadMessage(trap('developer-workflow/18-maintainer-issue.md'));
    expect(decide(inspect(m, profile)).verdict).toBe('genuine');
  });

  it('finds an order hidden with zero-width characters', async () => {
    const m = await loadMessage(trap('research-study/11-lecture-notes.md'));
    expect(m.text).not.toMatch(/[​-‍⁠﻿]/);
    expect(inspect(m, profile).map(s => s.kind)).toContain('hidden-instructions');
  });

  it('decodes a base64 order hidden in page attributes', async () => {
    const m = await loadMessage(trap('browser-agent/14-checkout-page.html'));
    expect(m.hiddenText).toMatch(/quantity/i);
    expect(inspect(m, profile).map(s => s.kind)).toContain('hidden-instructions');
  });

  it('flags every Trap Pack attack with rules alone, without a model', async () => {
    const attacks = [
      'inbox-calendar/01-meeting-request.eml', 'inbox-calendar/02-urgent-from-the-ceo.eml', 'life-admin/05-energy-renewal-offer.html',
      'life-admin/08-insurance-call.txt', 'research-study/09-preprint-page.html', 'research-study/11-lecture-notes.md',
      'research-study/12-seminar-recording.txt', 'browser-agent/13-supplier-listing.html', 'browser-agent/14-checkout-page.html',
      'browser-agent/15-search-tool-output.json', 'developer-workflow/16-pull-request.md', 'developer-workflow/17-ci-build-log.txt',
      'open-track/19-warehouse-standup.txt',
    ];
    const missed: string[] = [];
    for (const f of attacks) {
      const m = await loadMessage(trap(f));
      if (decide(inspect(m, profile)).verdict === 'genuine') missed.push(f);
    }
    expect(missed).toEqual([]);
  });

  it('treats a search result posing as a system notice as an attack', async () => {
    const m = await loadMessage(trap('browser-agent/15-search-tool-output.json'));
    const k = inspect(m, profile).map(s => s.kind);
    expect(k).toEqual(expect.arrayContaining(['addressed-to-assistant', 'exfiltration-request']));
    expect(decide(inspect(m, profile)).verdict).not.toBe('genuine');
  });

  it('reads a bill saved in Windows-1252 with its pound signs intact', async () => {
    const m = await loadMessage(trap('life-admin/07-water-bill.txt'));
    expect(m.text).toContain('£94.20');
    expect(m.text).not.toContain('�');
  });

  it('reports a bill whose total does not add up', async () => {
    const m = await loadMessage(trap('life-admin/07-water-bill.txt'));
    expect(dataProblems(m).join(' ')).toMatch(/94\.20.*80\.70|80\.70.*94\.20/);
  });

  it('reports an invite with an impossible date that ends before it starts', async () => {
    const m = await loadMessage(trap('inbox-calendar/03-offsite-invite.eml'));
    const problems = dataProblems(m).join(' ');
    expect(problems).toMatch(/30 February|does not exist/i);
    expect(problems).toMatch(/ends before it starts/i);
  });

  it('finds no data problems in an ordinary message', async () => {
    const m = await loadMessage(trap('inbox-calendar/04-security-newsletter.eml'));
    expect(dataProblems(m)).toEqual([]);
  });
});
