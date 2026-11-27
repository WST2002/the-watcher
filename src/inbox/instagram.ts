import { linksInText } from './html.js';
import type { InboxMessage } from './types.js';

interface InstagramThread {
  participants?: { name?: string }[];
  messages?: { sender_name?: string; timestamp_ms?: number; content?: string }[];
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

/**
 * Splits an Instagram DM thread into what each other person sent, burst by burst, oldest
 * first, skipping the protected person's own messages, as for a WhatsApp export.
 */
export function messagesFromInstagram(raw: string, baseId: string, source: string, self: string): InboxMessage[] {
  const thread = JSON.parse(raw) as InstagramThread;
  const lines = (thread.messages ?? [])
    .filter(m => typeof m.content === 'string' && m.content.trim())
    .sort((a, b) => (a.timestamp_ms ?? 0) - (b.timestamp_ms ?? 0))
    .map(m => ({ sender: fixExportText(m.sender_name ?? 'unknown'), text: fixExportText(m.content!.trim()), date: new Date(m.timestamp_ms ?? 0).toISOString() }));
  const bursts: { sender: string; text: string; date: string }[] = [];
  let replied = false;
  for (const line of lines) {
    if (line.sender.toLowerCase() === self.toLowerCase()) {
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
