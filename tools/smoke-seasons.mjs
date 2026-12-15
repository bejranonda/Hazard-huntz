#!/usr/bin/env node
// The smoke test on the three season dates a release is checked on, at once (v1.22.1).
//
//   CHROME_PATH=/opt/pw-browsers/chromium npm run smoke:seasons
//   npm run smoke:seasons -- --serial            one after another (a small machine)
//   npm run smoke:seasons -- --dates 2026-10-18,2027-04-10
//
// Each run is `node tests/smoke.mjs` with its own SMOKE_DATE, its own server on a free port and its own browser,
// as when they ran one after another; nothing is shared but the built `public/` folder, which no run writes.
// It prints each date's failed checks and its count, and exits 1 if any date failed.
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// 18 Oct 2026: the default day (flood season, prepare); 5 Dec 2026: dust; 10 Apr 2027: heat (v1.19.1).
const SEASONS = ['2026-10-18', '2026-12-05', '2027-04-10'];

const args = process.argv.slice(2);
const serial = args.includes('--serial');
const di = args.indexOf('--dates');
const dates = di >= 0 ? (args[di + 1] || '').split(',').filter(Boolean) : SEASONS;
if (!dates.length || dates.some((d) => !/^\d{4}-\d{2}-\d{2}$/.test(d))) {
  console.error('--dates takes YYYY-MM-DD dates separated by commas');
  process.exit(2);
}

function run(date) {
  return new Promise((resolve) => {
    const t0 = Date.now();
    let out = '';
    const child = spawn(process.execPath, ['tests/smoke.mjs'], { cwd: ROOT, env: { ...process.env, SMOKE_DATE: date } });
    child.stdout.on('data', (b) => { out += b; });
    child.stderr.on('data', (b) => { out += b; });
    child.on('close', (code) => resolve({ date, code, out, secs: Math.round((Date.now() - t0) / 1000) }));
  });
}

const t0 = Date.now();
const results = [];
if (serial) for (const d of dates) results.push(await run(d));
else results.push(...(await Promise.all(dates.map(run))));

let bad = 0;
for (const r of results) {
  const lines = r.out.split('\n');
  const total = lines.find((l) => /^\d+ passed, \d+ failed/.test(l));
  const failedChecks = lines.filter((l) => l.startsWith('✗'));
  const ok = r.code === 0 && total && !failedChecks.length;
  if (!ok) bad += 1;
  console.log(`${ok ? '✓' : '✗'} ${r.date}: ${total || `no summary (exit ${r.code})`} in ${r.secs} s`);
  for (const l of failedChecks) console.log(`    ${l}`);
  // A run that died before its summary: show its last lines, which hold the error.
  if (!total) console.log(lines.filter(Boolean).slice(-15).map((l) => `    ${l}`).join('\n'));
}
console.log(`${results.length - bad} of ${results.length} dates passed in ${Math.round((Date.now() - t0) / 1000)} s${serial ? ' (one after another)' : ' (at once)'}`);
process.exit(bad ? 1 : 0);
