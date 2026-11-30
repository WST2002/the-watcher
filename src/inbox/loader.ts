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

/** Bytes in a named character set; unknown or broken ones fall back the way decodeText does. */
function decodeBytes(bytes: Uint8Array, charset: string): string {
  const cs = charset.toLowerCase();
  if (/^(?:us-ascii|iso-8859-1|latin1|windows-1252|cp1252)$/.test(cs)) return fixC1(new TextDecoder('latin1').decode(bytes));
  if (cs && cs !== 'utf-8' && cs !== 'utf8') {
    try {
      return new TextDecoder(cs).decode(bytes);
    } catch {
      // An unknown charset name: read it as UTF-8 or Windows-1252 below.
    }
  }
  return decodeText(bytes);
}

/** Undoes the Content-Transfer-Encoding (base64 or quoted-printable) in the part's own charset. */
function decodeBody(body: string, encoding: string, charset: string): string {
  const enc = encoding.toLowerCase();
  if (enc === 'base64') return decodeBytes(Buffer.from(body.replace(/\s+/g, ''), 'base64'), charset);
  if (enc === 'quoted-printable') {
    const soft = body.replace(/=\r?\n/g, '');
    const bytes: number[] = [];
    for (let i = 0; i < soft.length; i++) {
      const hex = soft[i] === '=' ? /^[0-9A-Fa-f]{2}/.exec(soft.slice(i + 1, i + 3)) : null;
      if (hex) {
        bytes.push(parseInt(hex[0], 16));
        i += 2;
      } else bytes.push(...Buffer.from(soft[i]!, 'utf8'));
    }
    return decodeBytes(Uint8Array.from(bytes), charset);
  }
  return body;
}

/** "=?UTF-8?B?...?=" and "=?utf-8?Q?...?=" in a header (RFC 2047), as in a Hindi subject. */
export function decodeWords(value: string): string {
  return value
    .replace(/(\?=)\s+(=\?)/g, '$1$2')
    .replace(/=\?([^?]+)\?([BbQq])\?([^?]*)\?=/g, (_, cs: string, kind: string, text: string) =>
      kind.toUpperCase() === 'B' ? decodeBytes(Buffer.from(text, 'base64'), cs) : decodeBody(text.replace(/_/g, ' '), 'quoted-printable', cs),
    );
}

function parseParts(contentType: string, body: string, encoding = '7bit'): Part[] {
  const boundary = /boundary="?([^";]+)"?/i.exec(contentType)?.[1];
  const charset = /charset="?([^";\s]+)"?/i.exec(contentType)?.[1] ?? 'utf-8';
  if (!/^multipart\//i.test(contentType) || !boundary) {
    // Text is decoded for reading; an attachment keeps its raw form.
    return [{ contentType, body: /^text\//i.test(contentType) ? decodeBody(body, encoding, charset) : body }];
  }
  const parts: Part[] = [];
  for (const chunk of body.split(`--${boundary}`).slice(1)) {
    if (chunk.startsWith('--')) break;
    const [head, partBody] = splitHead(chunk.replace(/^\r?\n/, ''));
    const h = parseHeaders(head);
    const type = h.get('content-type') ?? 'text/plain';
    const name = /filename="?([^";]+)"?/i.exec(h.get('content-disposition') ?? '')?.[1] ?? /\bname="?([^";]+)"?/i.exec(type)?.[1];
    const filename = name ? decodeWords(name) : undefined;
    parts.push(...parseParts(type, partBody.trimEnd(), h.get('content-transfer-encoding') ?? '7bit').map(p => (filename ? { ...p, filename } : p)));
  }
  return parts;
}

/** A forwarded scam under a warning ("this is a scam, do not reply"): judge the warning, not the scam it quotes. */
const WARNS = /\b(?:scam|fraud|fake|phishing|do not (?:reply|click|pay)|don'?t (?:reply|click|pay)|ignore (?:it|this)|be careful|dhokha|farzi)\b|धोखा|फर्जी|सावधान/i;
const QUOTED_START = /^(?:-{2,}\s*(?:forwarded message|original message)\s*-{2,}|begin forwarded message:|on .{5,120} wrote:|>)/im;

function ownWords(text: string): string {
  const m = QUOTED_START.exec(text);
  if (!m || m.index === 0) return text;
  const top = text.slice(0, m.index).trim();
  return WARNS.test(top) ? top : text;
}

/** Latin-1 leaves 0x80-0x9F as invisible control characters; in mail they are Windows-1252 quotes and dashes. */
const CP1252: Record<number, string> = { 0x80: '€', 0x82: '‚', 0x83: 'ƒ', 0x84: '„', 0x85: '…', 0x86: '†', 0x87: '‡', 0x88: 'ˆ', 0x89: '‰', 0x8a: 'Š', 0x8b: '‹', 0x8c: 'Œ', 0x8e: 'Ž', 0x91: '‘', 0x92: '’', 0x93: '“', 0x94: '”', 0x95: '•', 0x96: '–', 0x97: '—', 0x98: '˜', 0x99: '™', 0x9a: 'š', 0x9b: '›', 0x9c: 'œ', 0x9e: 'ž', 0x9f: 'Ÿ' };

function fixC1(text: string): string {
  return text.replace(/[\u0080-\u009f]/g, c => CP1252[c.charCodeAt(0)] ?? c);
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
  for (const k of ['subject', 'from', 'reply-to']) if (h.has(k)) h.set(k, decodeWords(h.get(k)!));
  const parts = parseParts(h.get('content-type') ?? 'text/plain', body, h.get('content-transfer-encoding') ?? '7bit');
  const plain = parts.find(p => /^text\/plain/i.test(p.contentType) && !p.filename);
  const html = parts.find(p => /^text\/html/i.test(p.contentType) && !p.filename);
  const split = html ? splitHtml(html.body) : undefined;
  const text = ownWords((plain?.body ?? split?.text ?? '').trim());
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
  if (channel !== 'sms' && channel !== 'whatsapp' && channel !== 'instagram' && channel !== 'email') return undefined;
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
    return fixC1(new TextDecoder('latin1').decode(bytes));
  }
}

const ZERO_WIDTH = /[​-‍⁠﻿]/g;
const HAS_ZERO_WIDTH = /[​-‍⁠﻿]/;

/** Zero-width characters can split words so filters miss them. Strip them, and treat the lines they hid as hidden text. */
/**
 * Between two letters of an Indian script the zero-width (non-)joiner is ordinary spelling, as in
 * Kannada, Malayalam, Bengali and Marathi typing: it is not a trick.
 */
const INDIC_JOINER = /([\u0900-\u0DFF])[\u200C\u200D](?=[\u0900-\u0DFF])/g;

function withoutZeroWidth(message: InboxMessage): InboxMessage {
  const m = { ...message, text: message.text.replace(INDIC_JOINER, '$1') };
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
