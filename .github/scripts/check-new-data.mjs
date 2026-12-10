// The daily release's sanity check: compares each server's freshly downloaded Data.lua with the one in the last
// release (HEAD) and decides whether there's enough new data to release.
//   node .github/scripts/check-new-data.mjs            # old files from `git show HEAD:<file>`
//   node .github/scripts/check-new-data.mjs --old DIR  # old files from DIR/<server dir>.lua (for testing)
// Release when, over all servers, at least MIN_NEW scores are new (a new character, or a known character in a new
// spec) or at least MIN_MOVED characters' scores moved by MOVE_TENTHS or more (default 1.0 point). Scores are
// percentiles, so new characters move many others' a little; the move threshold keeps that from counting alone.
// Fails (exit 1) when a file is broken or a server lost more than MAX_SHRINK of its characters: each character keeps
// its best score ever, so the count only falls when something went wrong.
// Writes release=true|false to $GITHUB_OUTPUT and a table to $GITHUB_STEP_SUMMARY when they're set.
import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, readdirSync, readFileSync } from 'node:fs';

const env = (k, d) => (process.env[k] === undefined || process.env[k] === '' ? d : Number(process.env[k]));
const MIN_NEW = env('MIN_NEW', 100);
const MIN_MOVED = env('MIN_MOVED', 500);
const MOVE_TENTHS = env('MOVE_TENTHS', 10);
const MAX_SHRINK = env('MAX_SHRINK', 0.02);
const SPEC_SLOTS = 32; // packed entry = tenths * SPEC_SLOTS + spec index (SimScore/Core.lua)

const oldDir = process.argv[2] === '--old' ? process.argv[3] : null;
const oldText = (dir) => {
  if (oldDir) return existsSync(`${oldDir}/${dir}.lua`) ? readFileSync(`${oldDir}/${dir}.lua`, 'utf8') : null;
  try {
    return execFileSync('git', ['show', `HEAD:${dir}/Data.lua`], { encoding: 'utf8', maxBuffer: 1 << 28 });
  } catch {
    return null; // not in the last release yet
  }
};

// { count from the header line, entries: Map name -> Map spec -> tenths }
function parse(text, what) {
  const count = Number(text.split('\n', 1)[0].match(/^-- SimScore data by Instasims: .*, (\d+) characters$/)?.[1]);
  if (!Number.isFinite(count)) throw new Error(`${what}: no "-- SimScore data by Instasims: …, N characters" header`);
  const packed = /^d\.packed = true$/m.test(text);
  const entries = new Map();
  for (const m of text.matchAll(/^d\["(.+)"\]=(\{[\d,]+\}|\d+)$/gm)) {
    const nums = m[2].replace(/[{}]/g, '').split(',').map(Number);
    const specs = new Map();
    if (packed) for (const p of nums) specs.set(p % SPEC_SLOTS, Math.floor(p / SPEC_SLOTS));
    else for (let i = 0; i + 1 < nums.length; i += 2) specs.set(nums[i + 1], nums[i]);
    entries.set(m[1], specs);
  }
  if (entries.size !== count) throw new Error(`${what}: header says ${count} characters, file has ${entries.size}`);
  return { count, entries };
}

const rows = [];
const errors = [];
for (const dir of readdirSync('.').filter((d) => d.startsWith('SimScore_DB_')).sort()) {
  const server = dir.replace(/^SimScore_DB_/, '').replace('_', ' ');
  let cur;
  try {
    cur = parse(readFileSync(`${dir}/Data.lua`, 'utf8'), `${dir}/Data.lua`);
  } catch (e) {
    errors.push(e.message);
    continue;
  }
  const prevText = oldText(dir);
  const prev = prevText ? parse(prevText, `${dir} (last release)`) : { count: 0, entries: new Map() };
  let added = 0;
  let moved = 0;
  for (const [name, specs] of cur.entries) {
    const before = prev.entries.get(name);
    let biggest = 0;
    for (const [spec, tenths] of specs) {
      if (!before?.has(spec)) added++;
      else biggest = Math.max(biggest, Math.abs(tenths - before.get(spec)));
    }
    if (biggest >= MOVE_TENTHS) moved++;
  }
  if (prev.count > 0 && cur.count < prev.count * (1 - MAX_SHRINK)) {
    errors.push(`${server}: ${prev.count} -> ${cur.count} characters (more than ${MAX_SHRINK * 100} % fewer)`);
  }
  rows.push({ server, before: prev.count, after: cur.count, added, moved });
}

const total = (k) => rows.reduce((n, r) => n + r[k], 0);
const added = total('added');
const moved = total('moved');
const release = errors.length === 0 && (added >= MIN_NEW || moved >= MIN_MOVED);
const verdict = errors.length
  ? `broken data, not releasing:\n- ${errors.join('\n- ')}`
  : release
    ? `releasing: ${added} new scores, ${moved} moved (need ${MIN_NEW} new or ${MIN_MOVED} moved)`
    : `not enough new data, skipping: ${added} new scores, ${moved} moved (need ${MIN_NEW} new or ${MIN_MOVED} moved)`;

const table = [
  `| Server | Characters | New scores | Moved ≥ ${(MOVE_TENTHS / 10).toFixed(1)} |`,
  '|---|---|---|---|',
  ...rows.map((r) => `| ${r.server} | ${r.before} → ${r.after} | ${r.added} | ${r.moved} |`),
  `| **All** | ${total('before')} → ${total('after')} | ${added} | ${moved} |`,
].join('\n');
console.log(`${table}\n\n${verdict}`);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${table}\n\n${verdict}\n`);
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `release=${release}\n`);
process.exit(errors.length ? 1 : 0);
