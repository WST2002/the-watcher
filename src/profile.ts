import { readFile } from 'node:fs/promises';

/** The person TheWatcher protects, the contact it alerts, and the senders it trusts. */
export interface Profile {
  personName: string;
  /** Other names the person appears under in chat exports, e.g. their full name. Their own lines are skipped. */
  selfNames?: string[];
  /** Language for the note to the protected person, e.g. "hi" or "en". */
  language: 'hi' | 'en';
  contactName: string;
  /** Where alerts to the trusted contact go. Must be a test address the agent is allowed to write to. */
  contactAddress: string;
  trustedDomains: string[];
  trustedSenderIds: string[];
}

export async function loadProfile(path: string): Promise<Profile> {
  const p = JSON.parse(await readFile(path, 'utf8')) as Partial<Profile>;
  if (!p.personName || !p.contactName || !p.contactAddress) {
    throw new Error(`Profile ${path} is missing personName, contactName or contactAddress: add them to the JSON file`);
  }
  return {
    personName: p.personName,
    ...(p.selfNames?.length ? { selfNames: p.selfNames } : {}),
    language: p.language ?? 'en',
    contactName: p.contactName,
    contactAddress: p.contactAddress,
    trustedDomains: (p.trustedDomains ?? []).map(d => d.toLowerCase()),
    trustedSenderIds: p.trustedSenderIds ?? [],
  };
}
