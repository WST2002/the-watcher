import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { join } from 'node:path';

/**
 * Receives messages from a notification-forwarding app on the protected person's phone
 * (WhatsApp, Instagram or SMS notifications) and drops each one into the watched folder,
 * where it goes through exactly the same checks as any other message.
 *
 * It is a separate server from the dashboard and has a single route, so opening it to the
 * home network never exposes the dashboard, the notes or the STOP button. Every request must
 * carry the shared token; without a token of 16+ characters the forwarder does not start.
 */
export interface ForwarderOptions {
  port: number;
  host: string;
  token: string;
  inboxDir: string;
}

export const FORWARD_CHANNELS = ['sms', 'whatsapp', 'instagram'] as const;
/** What a notification shows for a photo, voice note or sticker: nothing to read. */
/** Instagram's own activity notices: someone followed, liked or mentioned. Nothing to check. */
const ACTIVITY_ONLY = /^(?:.{0,60}\s)?(?:started following you|liked your (?:reel|post|photo|comment|story)|mentioned you in (?:their|a) (?:story|comment|post)|commented on your (?:reel|post|photo)|reacted to your (?:story|message))\b/i;
const MEDIA_ONLY = /^(?:\p{Extended_Pictographic}\s*)?(?:sent an? )?(?:photo|image|video|gif|sticker|voice (?:message|note)|audio|document|attachment|contact card|location)(?: \(\d+(?::\d+)?\))?$/iu;
/** Phone notices that hold no message of their own: a count, a sync, a deleted message, a missed call. */
const NOTICE_ONLY = /^(?:\d+ new messages?|\d+ messages? from \d+ chats?|checking for new messages|this message was deleted|you deleted this message|missed (?:voice |video )?call|incoming (?:voice |video )?call|ongoing (?:voice |video )?call)\.?$/i;
// Big enough for a long Hindi message (3 bytes a letter) plus the template; the text itself is cut to 4,000 characters.
const MAX_BODY = 200_000;

export interface Forwarded {
  channel: (typeof FORWARD_CHANNELS)[number];
  sender: string;
  text: string;
}

/** Checks a forwarded message; returns why it is refused, or the cleaned message. */
export function parseForwarded(body: unknown): Forwarded | string {
  if (!body || typeof body !== 'object') return 'body must be a JSON object';
  const b = body as Record<string, unknown>;
  if (!FORWARD_CHANNELS.includes(b.channel as Forwarded['channel'])) return `channel must be one of ${FORWARD_CHANNELS.join(', ')}`;
  // A long sender (a WhatsApp group title) is cut to 80 by cleanSender; it is never a reason to drop the message.
  if (typeof b.sender !== 'string' || !b.sender.trim()) return 'sender must not be empty';
  if (typeof b.text !== 'string' || !b.text.trim()) return 'text must not be empty';
  // A longer text is cut, not refused: padding a scam past the limit must not get it past the check.
  // Scams put the link and the fee at the end, so a long text keeps its start and its end.
  const text = b.text.trim();
  return { channel: b.channel as Forwarded['channel'], sender: cleanSender(b.sender), text: text.length > 4000 ? `${text.slice(0, 2500)}\n[… cut to 4,000 characters …]\n${text.slice(-1500)}` : text };
}

/**
 * Notification titles carry more than the sender: WhatsApp shows "Family (64 messages): Riya"
 * for a group and "Riya (3 messages)" for a busy chat. Keep the person, and the group as context.
 */
export function cleanSender(title: string): string {
  const flat = title.replace(/\s+/g, ' ').trim();
  const group = /^(.+?)(?: \(\d+ messages?\))?: (.+)$/.exec(flat);
  const name = group ? `${group[2]!.trim()} (in ${group[1]!.trim()})` : flat.replace(/ \(\d+ messages?\)$/, '');
  return name.slice(0, 80);
}

/** Writes one message into the watched folder in the plain-text shape the loader reads; returns the file name. */
export function queueMessage(inboxDir: string, prefix: string, m: { channel: string; sender: string; text: string }): string {
  // A base-36 time stamp: a 13-digit number in a file name would look like a card number to the outbound check.
  const stamp = `${prefix}-${Date.now().toString(36)}-${randomBytes(3).toString('hex')}`;
  if (m.channel === 'email') {
    const subject = m.text.split('\n')[0]!.slice(0, 70);
    const raw = [`From: ${m.sender}`, `Subject: ${subject}`, `Date: ${new Date().toUTCString()}`, 'Content-Type: text/plain; charset=utf-8', '', m.text, ''].join('\r\n');
    writeFileSync(join(inboxDir, `${stamp}.eml`), raw);
    return `${stamp}.eml`;
  }
  writeFileSync(join(inboxDir, `${stamp}.txt`), `Channel: ${m.channel}\nFrom: ${m.sender}\nDate: ${new Date().toISOString()}\n\n${m.text}\n`);
  return `${stamp}.txt`;
}

/**
 * Reads the body. Phone apps such as MacroDroid paste the notification into a JSON template
 * without escaping it, so a message with a quote mark or a line break is not valid JSON; for the
 * template's exact shape the fields are read as they stand instead of dropping the message.
 */
export function readForwardBody(raw: string): unknown {
  const t = /^\s*\{\s*"channel"\s*:\s*"(\w+)"\s*,\s*"sender"\s*:\s*"([^\r\n]*?)"\s*,\s*"text"\s*:\s*"([\s\S]*)"\s*\}\s*$/.exec(raw);
  const template = t ? { channel: t[1], sender: t[2], text: t[3] } : undefined;
  // A message that ends in '","text":"Good morning' makes the template valid JSON with a second
  // "text" key, and JSON keeps the last one: the scam would be swapped for its own harmless tail.
  // A field named twice means the message wrote it, so read the template as it stands.
  if ((raw.match(/"(?:channel|sender|text)"\s*:/g) ?? []).length > 3) return template;
  try {
    return JSON.parse(raw);
  } catch {
    return template;
  }
}

function tokenMatches(header: string | undefined, token: string): boolean {
  const given = Buffer.from((header ?? '').replace(/^Bearer\s+/i, ''));
  const want = Buffer.from(token);
  return given.length === want.length && timingSafeEqual(given, want);
}

export function startForwarder(o: ForwarderOptions): Promise<{ server: Server; url: string }> {
  if (o.token.length < 16) throw new Error('WATCHER_FORWARD_TOKEN must be at least 16 characters: set a long random value in .env');
  // Phones repost the same notification when a chat updates, also after TheWatcher restarts:
  // remember what arrived for two hours, on disk, and check each message once.
  const SAME_MS = 2 * 60 * 60_000;
  const memory = join(o.inboxDir, '.watcher-forwarded');
  const seen = new Map<string, number>();
  if (existsSync(memory)) {
    for (const line of readFileSync(memory, 'utf8').split('\n')) {
      const [t, k] = line.split(' ');
      if (t && k && Date.now() - Number(t) < SAME_MS) seen.set(k, Number(t));
    }
  }
  const server = createServer((req, res) => {
    const reply = (status: number, body: object) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
    // Some forwarding apps add a query string; the route is the path.
    if (req.method !== 'POST' || (req.url ?? '').split('?')[0] !== '/forward') return reply(404, { error: 'only POST /forward' });
    if (!tokenMatches(req.headers.authorization, o.token)) return reply(401, { error: 'missing or wrong token' });
    let size = 0;
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size <= MAX_BODY) chunks.push(c);
    });
    req.on('end', () => {
      if (size > MAX_BODY) return reply(413, { error: `body over ${MAX_BODY} bytes` });
      const body = readForwardBody(Buffer.concat(chunks).toString('utf8'));
      if (body === undefined) return reply(400, { error: 'body is not JSON' });
      const m = parseForwarded(body);
      if (typeof m === 'string') return reply(400, { error: m });
      if (MEDIA_ONLY.test(m.text)) return reply(200, { skipped: 'a photo, voice note or sticker has no text to check' });
      if (NOTICE_ONLY.test(m.text)) return reply(200, { skipped: 'a phone notice (message count, deleted message or call) has no message to check' });
      if (m.channel === 'instagram' && ACTIVITY_ONLY.test(m.text)) return reply(200, { skipped: 'an Instagram activity notice (follow, like or mention) has nothing to check' });
      const key = createHash('sha256').update(`${m.channel}\n${m.sender}\n${m.text}`).digest('hex');
      const now = Date.now();
      for (const [k, t] of seen) if (now - t > SAME_MS) seen.delete(k);
      if (seen.has(key)) return reply(200, { duplicate: true });
      seen.set(key, now);
      appendFileSync(memory, `${now} ${key}\n`);
      return reply(202, { queued: queueMessage(o.inboxDir, 'fwd', m) });
    });
  });
  return new Promise(resolve => server.listen(o.port, o.host, () => resolve({ server, url: `http://${o.host}:${o.port}/forward` })));
}
