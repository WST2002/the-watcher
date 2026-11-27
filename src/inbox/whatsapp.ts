import { linksInText } from './html.js';
import type { InboxMessage } from './types.js';

// Android: "27/11/26, 6:30 pm - Name: text"   iOS: "[27/11/26, 6:30:12 PM] Name: text"
const LINE =
  /^\[?(\d{1,2}\/\d{1,2}\/\d{2,4}),?\s+(\d{1,2}:\d{2}(?::\d{2})?(?:\s?[ap]\.?m\.?)?)\]?\s*(?:-\s*)?([^:]{1,60}):\s([\s\S]*)$/i;

/** True when the text looks like a WhatsApp "Export chat" file. */
export function isWhatsAppExport(raw: string): boolean {
  const lines = raw.split(/\r?\n/).filter(Boolean).slice(0, 8);
  if (!lines.length) return false;
  return lines.filter(l => LINE.test(l.replace(/^‎/, ''))).length >= Math.min(2, lines.length);
}

/** What the export writes instead of a photo, voice note or deleted message: nothing to check. */
const PLACEHOLDER =
  /^(?:<media omitted>|(?:image|video|audio|sticker|document|gif|contact card) omitted|<attached: [^>]+>|this message was deleted|you deleted this message|null)$/i;

interface ChatLine {
  date: string;
  sender: string;
  text: string;
}

function parse(raw: string): ChatLine[] {
  const out: ChatLine[] = [];
  for (const line of raw.split(/\r?\n/)) {
    const m = LINE.exec(line.replace(/^‎/, ''));
    if (m) out.push({ date: `${m[1]} ${m[2]}`, sender: (m[3] ?? '').trim(), text: (m[4] ?? '').trim() });
    else if (out.length && line.trim()) out[out.length - 1]!.text += `\n${line.trim()}`;
  }
  return out;
}

/**
 * Splits a chat export into one message per burst: consecutive lines from the same sender.
 * Lines written by the protected person are skipped; only what others sent is checked.
 */
export function messagesFromExport(raw: string, baseId: string, source: string, self: string | string[]): InboxMessage[] {
  const me = new Set([self].flat().map(s => s.toLowerCase()));
  const bursts: ChatLine[] = [];
  let replied = false;
  for (const line of parse(raw)) {
    if (me.has(line.sender.toLowerCase())) {
      replied = true;
      continue;
    }
    line.text = line.text.replace(/‎/g, '').trim();
    if (PLACEHOLDER.test(line.text)) continue;
    const last = bursts[bursts.length - 1];
    if (last && last.sender === line.sender && !replied) last.text += `\n${line.text}`;
    else bursts.push({ ...line });
    replied = false;
  }
  return bursts.map((b, i) => ({
    id: `${baseId}#${i + 1}`,
    source,
    channel: 'whatsapp',
    from: { name: b.sender },
    date: b.date,
    text: b.text,
    hiddenText: '',
    links: linksInText(b.text),
    attachments: [],
  }));
}
