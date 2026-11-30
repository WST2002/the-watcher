import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { extname, join } from 'node:path';
import type { Trace, TraceEvent } from '../agent/trace.js';
import { FORWARD_CHANNELS, parseForwarded, queueMessage } from '../inbox/forward.js';

const PAGE = readFileSync(new URL('./page.html', import.meta.url), 'utf8');

export interface Dashboard {
  server: Server;
  url: string;
  attach(trace: Trace): void;
  /** Resolves when the run may begin: at once, or with the tour when the visitor presses "Start the demo". */
  started: Promise<void>;
}

export interface DashboardOptions {
  /** The run reads the bundled sample messages: label them as samples. */
  demo?: boolean;
  /** Show the tour first; the run waits until the visitor presses "Start the demo". */
  tour?: boolean;
  /** The watched folder; when given, messages can be added from the page. */
  inboxDir?: string;
  /** A real mailbox: scams are moved on the server and alerts are emailed, so the page may say so. */
  mail?: boolean;
}

/**
 * Local live view of the agent: every trace event is streamed to the page as it happens,
 * and the STOP button aborts the run and leaves a KILL file so a restart stays stopped.
 */
const ARTIFACTS: Record<string, string> = { note: 'notes/{id}.txt', alert: 'outbox/{id}.eml', complaint: 'complaints/{id}.md' };

/**
 * What the agent wrote for one message, read-only. Only the three kinds above, only inside
 * a run folder, and the run and message names cannot climb out of it.
 */
export function readArtifact(runDir: string, q: URLSearchParams): string | undefined {
  const run = q.get('run') ?? '';
  const id = q.get('id') ?? '';
  const kind = q.get('kind') ?? '';
  // Own keys only: "constructor" or "__proto__" must not reach Object.prototype.
  const pattern = Object.hasOwn(ARTIFACTS, kind) ? ARTIFACTS[kind] : undefined;
  if (!pattern || !/^[\w-]+$/.test(run) || !id || /[\\/]|\.\./.test(id)) return undefined;
  const file = join(runDir, run, pattern.replace('{id}', id));
  return existsSync(file) ? readFileSync(file, 'utf8') : undefined;
}

/** Shown above the live view when the run reads the bundled sample messages, so nobody mistakes them for their own. */
const DEMO_NOTE =
  '<div class="demo"><p><span class="demo-tag">DEMO</span> These are <b>made-up sample messages</b> from <code>demo/inbox/</code>, here so you can watch TheWatcher work. ' +
  'Try your own with <b>Add a message</b> below.</p></div>';

const FILE_TYPES = new Set(['.eml', '.txt', '.html', '.htm', '.json']);
const MAX_ADD = 1_000_000;

/**
 * Checks a message added from the page: pasted text ({channel, sender, text}, where channel may
 * also be "email") or a dropped file ({file, content}). Returns why it is refused, or what to write.
 */
export function parseAdded(body: unknown): { kind: 'text'; channel: string; sender: string; text: string } | { kind: 'file'; ext: string; content: string } | string {
  if (!body || typeof body !== 'object') return 'body must be a JSON object';
  const b = body as Record<string, unknown>;
  if (typeof b.file === 'string') {
    const ext = extname(b.file).toLowerCase();
    if (!FILE_TYPES.has(ext)) return `file must be one of ${[...FILE_TYPES].join(', ')}`;
    if (typeof b.content !== 'string' || !b.content.trim()) return 'file is empty';
    return { kind: 'file', ext, content: b.content };
  }
  const channels: string[] = ['email', ...FORWARD_CHANNELS];
  if (!channels.includes(b.channel as string)) return `channel must be one of ${channels.join(', ')}`;
  // Sender and text get the same limits as a forwarded phone message.
  const m = parseForwarded({ ...b, channel: 'sms' });
  if (typeof m === 'string') return m;
  return { kind: 'text', channel: b.channel as string, sender: m.sender, text: m.text };
}

/** Only the page itself may change anything: a JSON body (so other sites cannot post without a preflight) from no origin or our own. */
function fromOurPage(req: IncomingMessage, url: string): boolean {
  return sameOrigin(req, url) && (req.headers['content-type'] ?? '').startsWith('application/json');
}

/** No origin (a local script or curl, which could write the KILL file anyway) or our own page; never another website. */
function sameOrigin(req: IncomingMessage, url: string): boolean {
  const origin = req.headers.origin;
  return origin === undefined || origin === url || origin === url.replace('127.0.0.1', 'localhost');
}

/** The Host header must be the address the dashboard listens on (127.0.0.1 or localhost, our port). */
function ownHost(host: string | undefined, url: string): boolean {
  const port = new URL(url).port;
  return host === `127.0.0.1:${port}` || host === `localhost:${port}`;
}

function readJson(req: IncomingMessage, max: number): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (c: Buffer) => {
      size += c.length;
      // Too large: answer 413 at once and drop the rest of the body instead of cutting the connection.
      if (size > max) reject(new Error('too large'));
      else chunks.push(c);
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'));
      } catch {
        reject(new Error('body is not JSON'));
      }
    });
  });
}

export function startDashboard(port: number, runDir: string, stop: AbortController, o: DashboardOptions = {}): Promise<Dashboard> {
  const events: TraceEvent[] = [];
  const clients = new Set<ServerResponse>();
  const send = (res: ServerResponse, e: TraceEvent) => res.write(`data: ${JSON.stringify(e)}\n\n`);
  let begin = () => {};
  let isStarted = !o.tour;
  const started = isStarted ? Promise.resolve() : new Promise<void>(r => (begin = r));
  let url = '';

  const server = createServer((req, res) => {
    try {
      route(req, res);
    } catch (e) {
      // A bad request must never take the agent down with it.
      if (!res.headersSent) res.writeHead(500, { 'content-type': 'application/json' }).end(JSON.stringify({ error: (e as Error).message }));
    }
  });

  function route(req: IncomingMessage, res: ServerResponse): unknown {
    const json = (status: number, body: object) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
    // Only answer to our own address: a page that rebinds its domain to 127.0.0.1 is refused.
    if (!ownHost(req.headers.host, url)) return json(421, { error: 'unknown host' });
    if (req.method === 'GET' && req.url === '/') {
      const config = { tour: !isStarted, add: Boolean(o.inboxDir), mail: Boolean(o.mail) };
      const page = PAGE.replace('<!--demo-->', o.demo ? DEMO_NOTE : '').replace('/*CONFIG*/{}', JSON.stringify(config));
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(page);
      return;
    }
    if (req.method === 'GET' && req.url === '/events') {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' });
      for (const e of events) send(res, e);
      clients.add(res);
      req.on('close', () => clients.delete(res));
      return;
    }
    if (req.method === 'GET' && req.url?.startsWith('/artifact?')) {
      const text = readArtifact(runDir, new URL(req.url, 'http://local').searchParams);
      if (text === undefined) res.writeHead(404).end();
      else res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' }).end(text);
      return;
    }
    if (req.method === 'POST' && req.url === '/stop') {
      // Another website must not be able to switch the agent off behind the user's back.
      if (!sameOrigin(req, url)) return json(403, { error: 'only the dashboard page can press STOP' });
      writeFileSync(join(runDir, 'KILL'), `Stopped from the dashboard at ${new Date().toISOString()}\n`);
      stop.abort();
      return json(200, { stopped: true });
    }
    if (req.method === 'POST' && req.url === '/start') {
      if (!fromOurPage(req, url)) return json(403, { error: 'only the dashboard page can start the run' });
      isStarted = true;
      begin();
      return json(200, { started: true });
    }
    if (req.method === 'POST' && req.url === '/add' && o.inboxDir) {
      if (!fromOurPage(req, url)) return json(403, { error: 'only the dashboard page can add messages' });
      const inboxDir = o.inboxDir;
      readJson(req, MAX_ADD).then(
        body => {
          const m = parseAdded(body);
          if (typeof m === 'string') return json(400, { error: m });
          if (m.kind === 'text') return json(202, { queued: queueMessage(inboxDir, 'added', m) });
          const name = `added-${Date.now().toString(36)}-${randomBytes(3).toString('hex')}${m.ext}`;
          writeFileSync(join(inboxDir, name), m.content);
          return json(202, { queued: name });
        },
        (e: Error) => json(e.message === 'too large' ? 413 : 400, { error: e.message }),
      );
      return;
    }
    res.writeHead(404).end();
  }

  return new Promise((resolve, reject) => {
    server.once('error', (e: NodeJS.ErrnoException) =>
      reject(e.code === 'EADDRINUSE' ? new Error(`Port ${port} is busy: TheWatcher may already be running at http://127.0.0.1:${port}. Stop it, or pick another port with --port.`) : e),
    );
    server.listen(port, '127.0.0.1', () => {
      const address = server.address();
      url = `http://127.0.0.1:${typeof address === 'object' && address ? address.port : port}`;
      resolve({
        server,
        url,
        started,
        attach(trace) {
          trace.onEvent(e => {
            events.push(e);
            for (const c of clients) send(c, e);
          });
        },
      });
    });
  });
}
