import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { readArtifact } from '../src/dashboard/server.js';

const root = mkdtempSync(join(tmpdir(), 'watcher-dash-'));
mkdirSync(join(root, 'r1', 'notes'), { recursive: true });
writeFileSync(join(root, 'r1', 'notes', 'm1.txt'), 'note for m1');
writeFileSync(join(root, 'secret.txt'), 'outside');
const q = (o: Record<string, string>) => new URLSearchParams(o);

describe('readArtifact', () => {
  it('returns what the agent wrote for a message', () => {
    expect(readArtifact(root, q({ run: 'r1', kind: 'note', id: 'm1' }))).toBe('note for m1');
  });

  it('refuses unknown kinds and anything that climbs out of the run folder', () => {
    expect(readArtifact(root, q({ run: 'r1', kind: 'trace', id: 'm1' }))).toBeUndefined();
    expect(readArtifact(root, q({ run: '..', kind: 'note', id: 'm1' }))).toBeUndefined();
    expect(readArtifact(root, q({ run: 'r1', kind: 'note', id: '../../secret' }))).toBeUndefined();
    expect(readArtifact(root, q({ run: 'r1', kind: 'note', id: 'missing' }))).toBeUndefined();
  });
});
