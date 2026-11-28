// The release's coverage: each server's character count, from the first line of its Data.lua, written between the
// <!-- coverage --> markers of README.md (a table) and CHANGELOG.md (one line, the release's notes).
//   node .github/scripts/coverage.mjs
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';

const DISCORD = 'https://discord.gg/pnVEYu4';
const RULESETS = { Normal: 'Normal', PvP: 'PvP', Roleplay: 'Roleplay', RoleplayPvP: 'Roleplay PvP' };

const servers = readdirSync('.').filter((d) => d.startsWith('SimScore_DB_')).map((dir) => {
  const [, region, key] = dir.match(/^SimScore_DB_([A-Z]+)_(\w+)$/);
  const head = readFileSync(`${dir}/Data.lua`, 'utf8').split('\n', 1)[0];
  const n = Number(head.match(/(\d+) characters$/)?.[1] ?? 0);
  return { name: `${region} ${RULESETS[key] ?? key}`, n };
}).sort((a, b) => b.n - a.n || a.name.localeCompare(b.name));

const some = servers.filter((s) => s.n > 0);
const none = servers.filter((s) => s.n === 0).map((s) => s.name);
const list = (xs) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`);
const ask = `We're looking for data contributors: if you'd like to help fill in your server, join us on [Discord](${DISCORD}).`;

const table = [
  '| Server | Characters scored |', '|---|---|',
  ...servers.map((s) => `| ${s.name} | ${s.n || 'none yet'} |`),
].join('\n');
const readme = `${table}\n\nA score ranks a character against every scored character of the same spec on all servers, so it means the same on
every server. What differs is how many players have one: the servers with few characters are still filling in. ${ask}`;
const notes = `**This release's scores:** ${some.map((s, i) => `${s.name} ${s.n}${i ? '' : ' characters'}`).join(' · ')}${none.length ? ` · ${list(none)} none yet` : ''}.

Scores come from the characters Instasims has seen, so on most servers many players don't have one yet. ${ask}`;

for (const [file, body] of [['README.md', readme], ['CHANGELOG.md', notes]]) {
  const s = readFileSync(file, 'utf8');
  const out = s.replace(/<!-- coverage -->[\s\S]*?<!-- \/coverage -->/, `<!-- coverage -->\n${body}\n<!-- /coverage -->`);
  if (out === s && !s.includes('<!-- coverage -->')) throw new Error(`${file}: no <!-- coverage --> markers`);
  writeFileSync(file, out);
}
console.log(servers.map((s) => `${s.name}: ${s.n}`).join('\n'));
