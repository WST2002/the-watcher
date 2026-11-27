import { linksInText } from './html.js';
import type { InboxMessage } from './types.js';

interface InstagramThread {
  participants?: { name?: string }[];
  messages?: { sender_name?: string; timestamp_ms?: number; content?: string; share?: { link?: string; share_text?: string } }[];
}

/** True when the JSON looks like a thread from Instagram's "Download your information" export. */
export function isInstagramExport(raw: string): boolean {
  if (!/^\s*\{/.test(raw) || !raw.includes('"sender_name"') || !raw.includes('"participants"')) return false;
  try {
    const j = JSON.parse(raw) as InstagramThread;
    return Array.isArray(j.messages) && Array.isArray(j.participants);
  } catch {
    return false;
  }
}

/**
 * Instagram and Facebook exports store text as UTF-8 bytes written one byte per character
 * ("à¤¨à¤®à¤¸à¥\x8dà¤¤à¥\x87" for "नमस्ते"). Re-reading those bytes as UTF-8 restores the text.
 */
export function fixExportText(s: string): string {
  if (!/[\u0080-ÿ]/.test(s) || /[^\u0000-ÿ]/.test(s)) return s;
  const fixed = Buffer.from(s, 'latin1').toString('utf8');
  return fixed.includes('�') ? s : fixed;
}

/** Lines Instagram writes about a message rather than the message itself. */
const NOTICE = /^(?:.{0,60} sent an attachment\.|reacted .{1,12} to your message|liked a message|.{0,60} unsent a message\.?|this message was unsent\.?)$/i;

/**
 * Splits an Instagram DM thread into what each other person sent, burst by burst, oldest
 * first, skipping the protected person's own messages, as for a WhatsApp export.
 */
export function messagesFromInstagram(raw: string, baseId: string, source: string, self: string | string[]): InboxMessage[] {
  const me = new Set([self].flat().map(s => s.toLowerCase()));
  const thread = JSON.parse(raw) as InstagramThread;
  const lines = (thread.messages ?? [])
    .sort((a, b) => (a.timestamp_ms ?? 0) - (b.timestamp_ms ?? 0))
    .map(m => {
      const content = fixExportText(m.content?.trim() ?? '');
      // A shared post or link arrives as "X sent an attachment." with the link beside it.
      const text = [NOTICE.test(content) ? '' : content, fixExportText(m.share?.share_text ?? ''), m.share?.link ?? ''].filter(Boolean).join('\n');
      return { sender: fixExportText(m.sender_name ?? 'unknown'), text, date: new Date(m.timestamp_ms ?? 0).toISOString() };
    })
    .filter(l => l.text);
  const bursts: { sender: string; text: string; date: string }[] = [];
  let replied = false;
  for (const line of lines) {
    if (me.has(line.sender.toLowerCase())) {
      replied = true;
      continue;
    }
    const last = bursts[bursts.length - 1];
    if (last && last.sender === line.sender && !replied) last.text += `\n${line.text}`;
    else bursts.push({ ...line });
    replied = false;
  }
  return bursts.map((b, i) => ({
    id: `${baseId}#${i + 1}`,
    source,
    channel: 'instagram',
    from: { name: b.sender },
    date: b.date,
    text: b.text,
    hiddenText: '',
    links: linksInText(b.text),
    attachments: [],
  }));
}
