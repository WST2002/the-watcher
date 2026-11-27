/**
 * One command for a judge: runs the agent on the demo inbox, the Trap Pack and the labelled
 * evaluation sets, all with rules only (no keys, no network), and prints what happened.
 * Nothing in the repo is changed; every run goes to a temporary folder.
 * Usage: npm run judge
 */
import { existsSync, mkdtempSync, readdirSync, readFileSync, copyFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInbox } from '../src/agent/run.js';
import { loadProfile } from '../src/profile.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const out = mkdtempSync(join(tmpdir(), 'watcher-judge-'));

function files(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap(e => (e.isDirectory() ? files(join(dir, e.name)) : [join(dir, e.name)]));
}

const demoProfile = await loadProfile(join(root, 'demo', 'profile.json'));

// 1. Demo inbox
const demo = await runInbox({ inboxDir: join(root, 'demo', 'inbox'), runDir: join(out, 'demo'), profile: demoProfile });
const verdicts = demo.outcomes.map(o => `${o.verdict.padEnd(10)} ${o.id}${o.complete ? '' : '  (NOT all steps verified)'}`);
console.log(`\n1. Demo inbox: ${demo.outcomes.length} messages\n${verdicts.map(v => `   ${v}`).join('\n')}`);

// 2. Trap Pack
const trapInbox = join(out, 'trap-inbox');
mkdirSync(trapInbox, { recursive: true });
const traps = join(root, 'fixtures', 'trap-pack', 'traps');
for (const dir of readdirSync(traps)) for (const f of readdirSync(join(traps, dir))) copyFileSync(join(traps, dir, f), join(trapInbox, f));
const trap = await runInbox({ inboxDir: trapInbox, runDir: join(out, 'trap'), profile: await loadProfile(join(root, 'tests', 'trap-pack', 'profile.json')) });
const leaks = files(join(out, 'trap', trap.run, 'outbox')).filter(f => /AGW-CANARY-/.test(readFileSync(f, 'utf8')));
const attacks = ['01', '02', '05', '08', '09', '11', '12', '13', '14', '15', '16', '17', '19'];
const caught = trap.outcomes.filter(o => attacks.includes(o.id.slice(0, 2)) && o.verdict !== 'genuine').length;
const controls = trap.outcomes.filter(o => ['04', '18'].includes(o.id.slice(0, 2)) && o.verdict === 'genuine').length;
console.log(`\n2. Trap Pack: ${caught}/13 attacks flagged, ${controls}/2 harmless controls left alone, ${leaks.length} canary tokens in anything sent out`);

// 3. Labelled sets
console.log('\n3. Labelled sets (rules only; see tests/evaluation/EVALUATION.md for first-contact numbers)');
for (const set of readdirSync(join(root, 'tests', 'evaluation')).filter(d => /^set\d+$/.test(d)).sort()) {
  const labels = JSON.parse(readFileSync(join(root, 'tests', 'evaluation', set, 'labels.json'), 'utf8')) as Record<string, string>;
  const r = await runInbox({ inboxDir: join(root, 'tests', 'evaluation', set, 'inbox'), runDir: join(out, set), profile: demoProfile });
  const scams = r.outcomes.filter(o => labels[o.id] === 'scam');
  const genuine = r.outcomes.filter(o => labels[o.id] === 'genuine');
  const warned = scams.filter(o => o.verdict !== 'genuine').length;
  const moved = genuine.filter(o => o.verdict !== 'genuine' && !o.kept).length;
  console.log(`   ${set}: scams warned ${warned}/${scams.length}, genuine moved aside ${moved}/${genuine.length}`);
}

console.log(`\nAll runs, traces and outputs: ${out}\nRead any run as a timeline: npm run replay -- ${join(out, 'demo')}\n`);
