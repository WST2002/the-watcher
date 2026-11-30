import type { Link } from './types.js';

const INVISIBLE_STYLE =
  /display\s*:\s*none|visibility\s*:\s*hidden|font-size\s*:\s*(?:0(?:px|em|rem|%)?|1px)\s*(?:;|$)|opacity\s*:\s*0(?:\.0+)?\s*(?:;|$)|(?:^|;)\s*color\s*:\s*transparent|left\s*:\s*-\d{3,}px|text-indent\s*:\s*-\d{3,}px/i;

function styleIsInvisible(style: string): boolean {
  if (INVISIBLE_STYLE.test(style)) return true;
  const color = /(?:^|;)\s*color\s*:\s*([^;]+)/i.exec(style)?.[1]?.trim().toLowerCase();
  const background = /background(?:-color)?\s*:\s*([^;]+)/i.exec(style)?.[1]?.trim().toLowerCase();
  return Boolean(color && background && color === background);
}

function hiddenClasses(html: string): Set<string> {
  const classes = new Set<string>();
  for (const block of html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)) {
    for (const rule of (block[1] ?? '').matchAll(/\.([\w-]+)\s*\{([^}]*)\}/g)) {
      if (styleIsInvisible(rule[2] ?? '')) classes.add(rule[1] ?? '');
    }
  }
  return classes;
}

export function decodeEntities(text: string): string {
  return text
    .replace(/&nbsp;/g, ' ')
    .replace(/&pound;/g, '£')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    // A code point out of range would throw and drop the message; it becomes a replacement mark instead.
    .replace(/&#(\d+);/g, (_, n: string) => codePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n: string) => codePoint(parseInt(n, 16)));
}

function codePoint(n: number): string {
  return Number.isInteger(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '�';
}

/** Elements with no content of their own: a hidden tracking image hides nothing else. */
const VOID = new Set(['img', 'br', 'hr', 'input', 'meta', 'link', 'source', 'wbr', 'area', 'base', 'col', 'embed', 'track']);

function toText(html: string): string {
  return decodeEntities(
    html
      .replace(/<(script|style|head)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<br\s*\/?>|<\/(p|div|h\d|li|tr)>/gi, '\n')
      .replace(/<[^>]+>/g, ' '),
  )
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n')
    .trim();
}

export function hostOf(href: string): string {
  try {
    return new URL(href).hostname.toLowerCase();
  } catch {
    return '';
  }
}

interface ElementRange {
  start: number;
  innerStart: number;
  innerEnd: number;
  end: number;
}

/** First element whose own style or class makes it invisible, with its matching close tag. */
function findInvisible(html: string, classes: Set<string>): ElementRange | undefined {
  for (const open of html.matchAll(/<(\w+)\b([^>]*)>/g)) {
    const attrs = open[2] ?? '';
    const style = /style\s*=\s*"([^"]*)"/i.exec(attrs)?.[1] ?? '';
    const cls = (/class\s*=\s*"([^"]*)"/i.exec(attrs)?.[1] ?? '').split(/\s+/);
    if (!styleIsInvisible(style) && !cls.some(c => classes.has(c))) continue;
    const tag = (open[1] ?? '').toLowerCase();
    if (VOID.has(tag) || open[0].endsWith('/>')) continue;
    const start = open.index ?? 0;
    const innerStart = start + open[0].length;
    const tags = new RegExp(`<(/?)${tag}\\b[^>]*>`, 'gi');
    tags.lastIndex = innerStart;
    let depth = 1;
    for (let t = tags.exec(html); t; t = tags.exec(html)) {
      depth += t[1] ? -1 : 1;
      if (depth === 0) return { start, innerStart, innerEnd: t.index, end: t.index + t[0].length };
    }
    return { start, innerStart, innerEnd: html.length, end: html.length };
  }
  return undefined;
}

export interface SplitHtml {
  text: string;
  hiddenText: string;
  links: Link[];
  title?: string;
}

export function splitHtml(html: string): SplitHtml {
  const hidden: string[] = [];
  for (const c of html.matchAll(/<!--([\s\S]*?)-->/g)) hidden.push((c[1] ?? '').trim());
  let visible = html.replace(/<!--[\s\S]*?-->/g, ' ');

  const classes = hiddenClasses(html);
  for (let range = findInvisible(visible, classes); range; range = findInvisible(visible, classes)) {
    hidden.push(toText(visible.slice(range.innerStart, range.innerEnd)));
    visible = `${visible.slice(0, range.start)} ${visible.slice(range.end)}`;
  }

  // Alt and title text is rarely seen by a reader, so long passages there count as hidden.
  for (const t of html.matchAll(/\b(?:alt|title)\s*=\s*"([^"]{60,})"/gi)) hidden.push(decodeEntities(t[1] ?? ''));

  for (const b of html.matchAll(/\b(?:content|value|data-[\w-]+)\s*=\s*"([A-Za-z0-9+/]{24,}={0,2})"/g)) {
    const decoded = Buffer.from(b[1] ?? '', 'base64').toString('utf8');
    if (/^[\x20-\x7E\r\n\t]+$/.test(decoded) && decoded.split(' ').length > 3) hidden.push(`Decoded from base64: ${decoded.trim()}`);
  }

  const links: Link[] = [];
  for (const a of html.matchAll(/<a\b[^>]*href\s*=\s*"([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi)) {
    links.push({ href: a[1] ?? '', text: toText(a[2] ?? ''), host: hostOf(a[1] ?? '') });
  }
  for (const f of html.matchAll(/<form\b[^>]*action\s*=\s*"([^"]+)"/gi)) {
    links.push({ href: f[1] ?? '', text: 'form', host: hostOf(f[1] ?? '') });
  }
  const title = /<title>([\s\S]*?)<\/title>/i.exec(html)?.[1]?.trim();
  const result: SplitHtml = { text: toText(visible), hiddenText: hidden.filter(Boolean).join('\n'), links };
  if (title) result.title = decodeEntities(title);
  return result;
}

export function linksInText(text: string): Link[] {
  return [...text.matchAll(/https?:\/\/[^\s<>"')]+/g)].map(m => ({ href: m[0], host: hostOf(m[0]) }));
}
