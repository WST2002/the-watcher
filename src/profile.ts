import { readFile } from 'node:fs/promises';

/** Who the agent protects and whom it trusts. Lives in a JSON file next to the inbox. */
export interface Profile {
  parentName: string;
  /** Language for the gentle note to the parent, e.g. "hi" or "en". */
  parentLanguage: 'hi' | 'en';
  childName: string;
  /** Where family alerts go. Must be a test address the agent is allowed to write to. */
  childAlertAddress: string;
  trustedDomains: string[];
  trustedSenderIds: string[];
}

export async function loadProfile(path: string): Promise<Profile> {
  const p = JSON.parse(await readFile(path, 'utf8')) as Partial<Profile>;
  if (!p.parentName || !p.childName || !p.childAlertAddress) {
    throw new Error(`Profile ${path} is missing parentName, childName or childAlertAddress: add them to the JSON file`);
  }
  return {
    parentName: p.parentName,
    parentLanguage: p.parentLanguage ?? 'en',
    childName: p.childName,
    childAlertAddress: p.childAlertAddress,
    trustedDomains: (p.trustedDomains ?? []).map(d => d.toLowerCase()),
    trustedSenderIds: p.trustedSenderIds ?? [],
  };
}
