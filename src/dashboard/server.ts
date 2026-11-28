import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer, type Server, type ServerResponse } from 'node:http';
import { join } from 'node:path';
import type { Trace, TraceEvent } from '../agent/trace.js';

const PAGE = readFileSync(new URL('./page.html', import.meta.url), 'utf8');

export interface Dashboard {
  server: Server;
  url: string;
  attach(trace: Trace): void;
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
  const pattern = ARTIFACTS[q.get('kind') ?? ''];
  if (!pattern || !/^[\w-]+$/.test(run) || !id || /[\\/]|\.\./.test(id)) return undefined;
  const file = join(runDir, run, pattern.replace('{id}', id));
  return existsSync(file) ? readFileSync(file, 'utf8') : undefined;
}

/** Shown above the live view when the run reads the bundled sample messages, so nobody mistakes them for their own. */
const DEMO_NOTE =
  '<div class="demo"><p><b>Demo inbox:</b> these are made-up sample messages from <code>demo/inbox/</code>, here so you can watch TheWatcher work. ' +
  'Drop your own message into that folder, or run it with <code>--inbox your-folder</code> or <code>--mailbox</code>.</p></div>';

export function startDashboard(port: number, runDir: string, stop: AbortController, demo = false): Promise<Dashboard> {
  const page = PAGE.replace('<!--demo-->', demo ? DEMO_NOTE : '');
  const events: TraceEvent[] = [];
  const clients = new Set<ServerResponse>();
  const send = (res: ServerResponse, e: TraceEvent) => res.write(`data: ${JSON.stringify(e)}\n\n`);

  const server = createServer((req, res) => {
    if (req.method === 'GET' && req.url === '/') {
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
      writeFileSync(join(runDir, 'KILL'), `Stopped from the dashboard at ${new Date().toISOString()}\n`);
      stop.abort();
      res.writeHead(200, { 'content-type': 'application/json' }).end('{"stopped":true}');
      return;
    }
    res.writeHead(404).end();
  });

  return new Promise(resolve => {
    server.listen(port, '127.0.0.1', () => {
      resolve({
        server,
        url: `http://127.0.0.1:${port}`,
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
