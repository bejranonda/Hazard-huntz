#!/usr/bin/env node
// The fingerprint of every mode's daily houses, month by month (v1.22.0).
// A daily house and every challenge link already sent depend on the pool of
// lessons, decoys and slots of its mode, so a change there must be meant
// (GUIDELINES §2.4, rule 114). The unit test compares the houses with
// tests/houses.json and names the modes and months that changed.
//   node tools/houses.mjs            compare with tests/houses.json
//   node tools/houses.mjs --write    record the houses as they are now (after a change you meant; say so in the commit)

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateHouse } from '../public/js/house.js';
import { setModes } from '../public/js/modes.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const HOUSES_FILE = path.join(ROOT, 'tests/houses.json');
// A fixed window: the months people have played or will soon play.
export const FROM = '2026-10', MONTHS = 18;

const pad = (n) => String(n).padStart(2, '0');
function monthsOf(from, n) {
  const [y, m] = from.split('-').map(Number);
  return Array.from({ length: n }, (_, i) => { const d = new Date(Date.UTC(y, m - 1 + i, 1)); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`; });
}
const daysOf = (month) => { const [y, m] = month.split('-').map(Number); const n = new Date(Date.UTC(y, m, 0)).getUTCDate(); return Array.from({ length: n }, (_, i) => `${y}${pad(m)}${pad(i + 1)}`); };
const sig = (h) => JSON.stringify([h.rooms.map((r) => r.id), h.targets.map((p) => [p.ref.id, p.slot]), h.decoys.map((p) => [p.ref.id, p.slot])]);

// { mode: { 'YYYY-MM': 12 hex characters } }
export function houseFingerprints(content) {
  setModes(content.config.modes);
  const out = {};
  for (const mode of content.config.modes.map((m) => m.id)) {
    out[mode] = {};
    for (const month of monthsOf(FROM, MONTHS)) {
      const hash = crypto.createHash('sha256');
      for (const day of daysOf(month)) hash.update(sig(generateHouse(content, mode, day)));
      out[mode][month] = hash.digest('hex').slice(0, 12);
    }
  }
  return out;
}

// What differs between the recorded houses and the houses now: ['storm: 2026-12 … 2027-03 (4 months)', 'quake: not recorded']
export function houseChanges(recorded, now) {
  const out = [];
  for (const [mode, months] of Object.entries(now)) {
    if (!recorded[mode]) { out.push(`${mode}: not recorded`); continue; }
    const changed = Object.keys(months).filter((m) => recorded[mode][m] !== months[m]);
    if (changed.length) out.push(`${mode}: ${changed[0]}${changed.length > 1 ? ` … ${changed[changed.length - 1]}` : ''} (${changed.length} month${changed.length > 1 ? 's' : ''})`);
  }
  for (const mode of Object.keys(recorded)) if (!now[mode]) out.push(`${mode}: recorded, but the mode is gone`);
  return out;
}

export function loadContentFiles() {
  const read = (f) => JSON.parse(fs.readFileSync(path.join(ROOT, 'public/content', `${f}.json`), 'utf8'));
  const items = read('items');
  return { config: read('config'), rooms: read('rooms').rooms, items: items.items, decoys: items.decoys };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const now = houseFingerprints(loadContentFiles());
  if (process.argv.includes('--write')) {
    fs.writeFileSync(HOUSES_FILE, `${JSON.stringify({ _readme: 'Fingerprints of every mode\'s daily houses by month, written by `npm run houses -- --write`. The unit test fails when a house changes; write again only after a change you meant, and say so in the commit.', from: FROM, months: MONTHS, modes: now }, null, 2)}\n`);
    console.log(`wrote tests/houses.json: ${Object.keys(now).length} modes x ${MONTHS} months from ${FROM}`);
  } else {
    const recorded = fs.existsSync(HOUSES_FILE) ? JSON.parse(fs.readFileSync(HOUSES_FILE, 'utf8')).modes : {};
    const changes = houseChanges(recorded, now);
    console.log(changes.length ? `daily houses changed:\n  ${changes.join('\n  ')}\nIf you meant it, run: npm run houses -- --write (and say so in the commit)` : `daily houses unchanged: ${Object.keys(now).length} modes x ${MONTHS} months from ${FROM}`);
    process.exit(changes.length ? 1 : 0);
  }
}
