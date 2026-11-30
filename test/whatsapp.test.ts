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

  it('reads a new Android export and an iPhone export, skipping media placeholders and every name the person goes by', () => {
    const android = '12/11/26, 9:41\u202fpm - +91 98111 22334: Parcel atak gaya hai\n12/11/26, 9:42\u202fpm - Ramesh Kumar: kaunsa?\n12/11/26, 9:43\u202fpm - +91 98111 22334: <Media omitted>';
    expect(messagesFromExport(android, 'a', 'a.txt', ['Papa', 'Ramesh Kumar']).map(m => m.text)).toEqual(['Parcel atak gaya hai']);
    const ios = '\u200e[12/11/26, 9:41:05 PM] Riya: dinner?\n\u200e[12/11/26, 9:46:00 PM] Riya: \u200eimage omitted\n\u200e[12/11/26, 9:47:00 PM] Riya: \u200e<attached: 00000012-PHOTO-2026-11-12.jpg>';
    expect(messagesFromExport(ios, 'i', 'i.txt', 'Papa').map(m => m.text)).toEqual(['dinner?']);
  });

  it('loads the demo export and flags the lottery scam', async () => {
    const p = await loadProfile(fileURLToPath(new URL('../demo/profile.json', import.meta.url)));
    const msgs = await loadMessages(exportFile, p);
    expect(msgs.length).toBe(2);
    expect(msgs.every(m => m.channel === 'whatsapp')).toBe(true);
    for (const m of msgs) expect(decide(inspect(m, p)).verdict).toBe('scam');
  });
});

// Found by dropping real-looking exports into the dashboard (round 6).
describe('WhatsApp exports from both phones', () => {
  it('drops system lines, the encryption notice, deleted and edited marks, and splits by day', () => {
    const iphone = [
      '‎[24/11/26, 10:02:11] Sunita Aunty: ‎Messages and calls are end-to-end encrypted. No one outside of this chat can read them.',
      '[24/11/26, 10:05:00] Sunita Aunty: Good morning ji',
      '‎[25/11/26, 08:00:13] Sunita Aunty: ‎This message was deleted.',
      '[25/11/26, 08:01:00] Sunita Aunty: Papa ji, mera naya number hai, 5000 bhej do, kisi ko mat batana <This message was edited>',
    ].join('\n');
    const ms = messagesFromExport(iphone, 'chat', 'chat.txt', 'Papa');
    expect(ms.map(m => m.text)).toEqual(['Good morning ji', 'Papa ji, mera naya number hai, 5000 bhej do, kisi ko mat batana']);
    expect(ms[1]?.date).toMatch(/^25\/11\/26/);
  });

  it('does not glue an Android group notice onto the message before it', () => {
    const android = ['20/11/2026, 18:05 - Neha: Done 👍', '20/11/2026, 18:09 - Rahul Sharma added Sunita Sharma', '20/11/2026, 18:10 - Neha left'].join('\n');
    expect(messagesFromExport(android, 'g', 'g.txt', 'Papa').map(m => m.text)).toEqual(['Done 👍']);
  });

  it('recognises an export whose first message is a long forward', () => {
    const lines = ['28/11/26, 9:00 am - Rahul: *PM KISAN YOJANA 2026*', ...Array.from({ length: 9 }, (_, i) => `line ${i} of the forward`), 'http://pmkisan-status.top/check', '28/11/26, 9:05 am - Papa: ok'];
    expect(isWhatsAppExport(lines.join('\n'))).toBe(true);
  });
});
