import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { decide } from '../src/agent/verdict.js';
import { loadMessages } from '../src/inbox/loader.js';
import { isWhatsAppExport, messagesFromExport } from '../src/inbox/whatsapp.js';
import { inspect } from '../src/inspect/signals.js';
import { loadProfile } from '../src/profile.js';

const exportFile = fileURLToPath(new URL('../demo/inbox/08-WhatsApp Chat with Lucky Draw.txt', import.meta.url));

describe('WhatsApp chat export', () => {
  it('recognises Android and iOS export lines', () => {
    expect(isWhatsAppExport('27/11/26, 7:02 pm - Asha: hi\n27/11/26, 7:03 pm - Asha: there')).toBe(true);
    expect(isWhatsAppExport('[27/11/26, 7:02:10 PM] Asha: hi\n[27/11/26, 7:03:11 PM] Ravi: hello')).toBe(true);
    expect(isWhatsAppExport('Channel: sms\nFrom: VM-ELECTR\n\nhello')).toBe(false);
    expect(isWhatsAppExport('')).toBe(false);
  });

  it('groups bursts by sender and skips what the protected person wrote', () => {
    const msgs = messagesFromExport('1/1/26, 9:00 am - X: a\n1/1/26, 9:01 am - X: b\n1/1/26, 9:02 am - Papa: who?\n1/1/26, 9:03 am - X: c', 'chat', 'chat.txt', 'Papa');
    expect(msgs.map(m => m.text)).toEqual(['a\nb', 'c']);
    expect(msgs.map(m => m.id)).toEqual(['chat#1', 'chat#2']);
  });

  it('loads the demo export and flags the lottery scam', async () => {
    const p = await loadProfile(fileURLToPath(new URL('../demo/profile.json', import.meta.url)));
    const msgs = await loadMessages(exportFile, p);
    expect(msgs.length).toBe(2);
    expect(msgs.every(m => m.channel === 'whatsapp')).toBe(true);
    for (const m of msgs) expect(decide(inspect(m, p)).verdict).toBe('scam');
  });
});
