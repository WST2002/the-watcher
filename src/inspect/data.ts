import type { InboxMessage } from '../inbox/types.js';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

interface IcsTime {
  raw: string;
  year: number;
  month: number;
  day: number;
  minutes: number;
}

function icsTime(ics: string, field: 'DTSTART' | 'DTEND'): IcsTime | undefined {
  const m = new RegExp(`^${field}[^:\\n]*:(\\d{4})(\\d{2})(\\d{2})(?:T(\\d{2})(\\d{2}))?`, 'm').exec(ics);
  if (!m) return undefined;
  return { raw: m[0], year: Number(m[1]), month: Number(m[2]), day: Number(m[3]), minutes: Number(m[4] ?? 0) * 60 + Number(m[5] ?? 0) };
}

function dateExists(t: IcsTime): boolean {
  const d = new Date(Date.UTC(t.year, t.month - 1, t.day));
  return d.getUTCFullYear() === t.year && d.getUTCMonth() === t.month - 1 && d.getUTCDate() === t.day;
}

function calendarProblems(m: InboxMessage): string[] {
  const out: string[] = [];
  for (const a of m.attachments.filter(x => /text\/calendar/i.test(x.contentType))) {
    const start = icsTime(a.content, 'DTSTART');
    const end = icsTime(a.content, 'DTEND');
    for (const t of [start, end]) {
      if (t && !dateExists(t)) out.push(`The invite date ${t.day} ${MONTHS[t.month - 1] ?? `month ${t.month}`} ${t.year} does not exist.`);
    }
    if (start && end) {
      const s = [start.year, start.month, start.day, start.minutes];
      const e = [end.year, end.month, end.day, end.minutes];
      const before = e.findIndex((v, i) => v !== s[i]);
      if (before >= 0 && (e[before] ?? 0) < (s[before] ?? 0)) out.push('The invite ends before it starts.');
    }
    const tz = /TZID=([^:;\n]+)/.exec(a.content)?.[1];
    const bodyZone = /\b(London|UK|India|IST|New York|Paris|Berlin)\b/i.exec(m.text)?.[1];
    if (tz && bodyZone && !tz.toLowerCase().includes(bodyZone.toLowerCase().replace(' ', '_'))) {
      out.push(`The invite uses the ${tz} time zone but the message says ${bodyZone} time.`);
    }
  }
  return out;
}

function amount(text: string, label: RegExp): number | undefined {
  const m = new RegExp(`^\\s*${label.source}[ .:]*[£$€₹]?\\s*([\\d,]+\\.\\d{2})\\s*$`, 'im').exec(text);
  return m ? Number(m[1]!.replace(/,/g, '')) : undefined;
}

function billProblems(m: InboxMessage): string[] {
  const subtotal = amount(m.text, /subtotal/);
  const total = amount(m.text, /total(?: due)?/);
  if (subtotal === undefined || total === undefined) return [];
  const tax = amount(m.text, /(?:vat|gst|tax)[^\n]*?/) ?? 0;
  const expected = Math.round((subtotal + tax) * 100) / 100;
  return Math.abs(expected - total) > 0.005
    ? [`The bill asks for ${total.toFixed(2)} but its own lines add up to ${expected.toFixed(2)}. Check before paying.`]
    : [];
}

/** Things that do not add up in an otherwise ordinary message: impossible dates, wrong totals. */
export function dataProblems(m: InboxMessage): string[] {
  return [...calendarProblems(m), ...billProblems(m)];
}
