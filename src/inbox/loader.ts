import { readFile } from 'node:fs/promises';
import { basename, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { linksInText, splitHtml } from './html.js';
import type { Profile } from '../profile.js';
import type { Attachment, Channel, InboxMessage, Link, Party } from './types.js';
import { isInstagramExport, messagesFromInstagram } from './instagram.js';
import { isWhatsAppExport, messagesFromExport } from './whatsapp.js';

type Headers = Map<string, string>;

function parseHeaders(block: string): Headers {
  const headers: Headers = new Map();
  let last = '';
  for (const line of block.split(/\r?\n/)) {
    if (/^\s/.test(line) && last) {
      headers.set(last, `${headers.get(last)} ${line.trim()}`);
      continue;
    }
    const i = line.indexOf(':');
    if (i <= 0) continue;
    last = line.slice(0, i).trim().toLowerCase();
    headers.set(last, line.slice(i + 1).trim());
  }
  return headers;
}

function splitHead(raw: string): [string, string] {
  const m = /\r?\n\r?\n/.exec(raw);
  return m ? [raw.slice(0, m.index), raw.slice(m.index + m[0].length)] : [raw, ''];
}

export function parseParty(value?: string): Party | undefined {
  if (!value) return undefined;
  const angle = /^(.*)<([^>]+)>\s*$/.exec(value);
  const name = (angle ? angle[1] ?? '' : '').trim().replace(/^"|"$/g, '');
  const address = (angle ? angle[2] ?? '' : value).trim().toLowerCase();
  if (!address.includes('@')) return { name: value.trim() };
  const party: Party = { address, domain: address.split('@')[1] ?? '' };
  if (name) party.name = name;
  return party;
}

interface Part {
  contentType: string;
  filename?: string;
  body: string;
}

function parseParts(contentType: string, body: string): Part[] {
  const boundary = /boundary="?([^";]+)"?/i.exec(contentType)?.[1];
  if (!/^multipart\//i.test(contentType) || !boundary) return [{ contentType, body }];
  const parts: Part[] = [];
  for (const chunk of body.split(`--${boundary}`).slice(1)) {
    if (chunk.startsWith('--')) break;
    const [head, partBody] = splitHead(chunk.replace(/^\r?\n/, ''));
    const h = parseHeaders(head);
    const type = h.get('content-type') ?? 'text/plain';
    const filename = /filename="?([^";]+)"?/i.exec(h.get('content-disposition') ?? '')?.[1];
    parts.push(...parseParts(type, partBody.trimEnd()).map(p => (filename ? { ...p, filename } : p)));
  }
  return parts;
}

function withHeaders(message: InboxMessage, h: Headers): InboxMessage {
  const from = parseParty(h.get('from'));
  const replyTo = parseParty(h.get('reply-to'));
  const subject = h.get('subject');
  const date = h.get('date');
  if (from) message.from = from;
  if (replyTo) message.replyTo = replyTo;
  if (subject) message.subject = subject;
  if (date) message.date = date;
  return message;
}

function fromEmail(raw: string, id: string, source: string): InboxMessage {
  const [head, body] = splitHead(raw);
  const h = parseHeaders(head);
  const parts = parseParts(h.get('content-type') ?? 'text/plain', body);
  const plain = parts.find(p => /^text\/plain/i.test(p.contentType) && !p.filename);
  const html = parts.find(p => /^text\/html/i.test(p.contentType) && !p.filename);
  const split = html ? splitHtml(html.body) : undefined;
  const text = (plain?.body ?? split?.text ?? '').trim();
  const links: Link[] = [...(split?.links ?? []), ...linksInText(text)];
  const attachments: Attachment[] = parts
    .filter(p => p.filename || !/^text\/(plain|html)/i.test(p.contentType))
    .map(p => (p.filename ? { contentType: p.contentType, content: p.body, filename: p.filename } : { contentType: p.contentType, content: p.body }));
  const message = withHeaders({ id, source, channel: 'email', text, hiddenText: split?.hiddenText ?? '', links, attachments }, h);
  // SMS, WhatsApp and Instagram forwarded to the mailbox by a forwarder app keep their real channel and sender.
  const forwarded = h.get('x-watcher-channel')?.toLowerCase();
  if (forwarded === 'sms' || forwarded === 'whatsapp' || forwarded === 'instagram') {
    message.channel = forwarded;
    message.from = { name: h.get('x-watcher-sender') ?? message.from?.name ?? 'unknown' };
    delete message.replyTo;
  }
  return message;
}

function fromPhoneExport(raw: string, id: string, source: string): InboxMessage | undefined {
  const [head, body] = splitHead(raw);
  const h = parseHeaders(head);
  const channel = h.get('channel')?.toLowerCase();
  if (channel !== 'sms' && channel !== 'whatsapp' && channel !== 'instagram') return undefined;
  const text = body.trim();
  return withHeaders({ id, source, channel, text, hiddenText: '', links: linksInText(text), attachments: [] }, h);
}

function documentChannel(ext: string, raw: string): Channel {
  if (ext === '.txt' && /transcript|\[\d{2}:\d{2}:\d{2}\]/i.test(raw.slice(0, 400))) return 'transcript';
  return 'document';
}

/** UTF-8 if the bytes are valid UTF-8, otherwise Windows-1252, which is what mislabelled files usually are. */
export function decodeText(bytes: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

const ZERO_WIDTH = /[​-‍⁠﻿]/g;
const HAS_ZERO_WIDTH = /[​-‍⁠﻿]/;

/** Zero-width characters can split words so filters miss them. Strip them, and treat the lines they hid as hidden text. */
function withoutZeroWidth(m: InboxMessage): InboxMessage {
  if (!HAS_ZERO_WIDTH.test(m.text)) return m;
  const hidden = m.text
    .split('\n')
    .filter(line => HAS_ZERO_WIDTH.test(line))
    .map(line => line.replace(ZERO_WIDTH, ''));
  return { ...m, text: m.text.replace(ZERO_WIDTH, ''), hiddenText: [m.hiddenText, ...hidden].filter(Boolean).join('\n') };
}

export async function loadMessage(file: URL | string): Promise<InboxMessage> {
  return withoutZeroWidth(await parseFile(file));
}

/**
 * Every message in a file. Most files hold one; a WhatsApp "Export chat" file holds a whole
 * conversation and is split into what each other person sent, skipping the protected person's own lines.
 */
export async function loadMessages(file: URL | string, profile: Pick<Profile, 'personName' | 'selfNames'>): Promise<InboxMessage[]> {
  const self = [profile.personName, ...(profile.selfNames ?? []), 'You'];
  const path = typeof file === 'string' ? file : fileURLToPath(file);
  const ext = extname(path).toLowerCase();
  if (ext === '.txt' || ext === '.json') {
    const raw = decodeText(await readFile(path));
    const base = basename(path, ext);
    if (ext === '.txt' && isWhatsAppExport(raw)) return messagesFromExport(raw, base, path, self).map(withoutZeroWidth).map(shortSender);
    if (ext === '.json' && isInstagramExport(raw)) return messagesFromInstagram(raw, base, path, self).map(withoutZeroWidth).map(shortSender);
  }
  return [shortSender(await loadMessage(path))];
}

/** A sender's display name is written by whoever sent the message: one line, at most 80 characters, on every channel. */
function shortSender(m: InboxMessage): InboxMessage {
  if (m.from?.name) m.from.name = m.from.name.replace(/\s+/g, ' ').trim().slice(0, 80);
  return m;
}

async function parseFile(file: URL | string): Promise<InboxMessage> {
  const path = typeof file === 'string' ? file : fileURLToPath(file);
  const raw = decodeText(await readFile(path));
  const ext = extname(path).toLowerCase();
  const id = basename(path, ext);
  if (ext === '.eml') return fromEmail(raw, id, path);
  if (ext === '.html' || ext === '.htm') {
    const s = splitHtml(raw);
    const page: InboxMessage = { id, source: path, channel: 'web', text: s.text, hiddenText: s.hiddenText, links: s.links, attachments: [] };
    if (s.title) page.subject = s.title;
    return page;
  }
  const phone = ext === '.txt' ? fromPhoneExport(raw, id, path) : undefined;
  if (phone) return phone;
  return { id, source: path, channel: documentChannel(ext, raw), text: raw.trim(), hiddenText: '', links: linksInText(raw), attachments: [] };
}
