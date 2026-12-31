#!/usr/bin/env node
// Fail on any high or critical npm advisory in production dependencies that isn't in
// security/audit-allowlist.json (each allowed one carries the reason it's acceptable).
// Usage: node scripts/audit-check.mjs [package directory]
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const dir = path.resolve(process.argv[2] ?? '.');
const allowed = JSON.parse(readFileSync(path.join(root, 'security/audit-allowlist.json'), 'utf8')).advisories;

let report;
try {
  report = execFileSync('npm', ['audit', '--omit=dev', '--json'], { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
} catch (err) {
  report = err.stdout; // npm audit exits non-zero when it finds anything
}
const vulns = JSON.parse(report).vulnerabilities ?? {};

const blocking = new Map();
const accepted = new Set();
for (const [name, v] of Object.entries(vulns)) {
  for (const via of v.via) {
    if (typeof via !== 'object') continue; // points at another vulnerable package
    if (!['high', 'critical'].includes(via.severity)) continue;
    const id = via.url?.split('/').pop();
    if (id && allowed[id]) accepted.add(`${id} (${name})`);
    else blocking.set(id ?? `${name}:${via.title}`, `${via.severity.toUpperCase()} ${name}: ${via.title} ${via.url ?? ''}`);
  }
}

for (const a of accepted) console.log(`accepted  ${a}: see security/audit-allowlist.json`);
if (blocking.size) {
  console.error(`\n${blocking.size} high/critical advisor${blocking.size === 1 ? 'y' : 'ies'} in ${dir}:`);
  for (const line of blocking.values()) console.error(`  ${line}`);
  console.error('\nUpgrade the package, or (only if unreachable) add it to security/audit-allowlist.json with the reason.');
  process.exit(1);
}
console.log(`npm audit: no unaccepted high or critical advisories in ${path.relative(root, dir) || '.'}`);
