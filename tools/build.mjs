#!/usr/bin/env node
// Build step for Cloudflare Pages (no npm dependencies, Node 18+):
//   1. validate every content JSON file (fails the build on mistakes)
//   2. write the link-preview pages: /c/p0..p10, /c/r0..r10, /checklist/*
//   3. stamp the site URL into index.html's Open Graph tags, canonical and JSON-LD
//   3b. write the SEO / AI-search files: /learn, robots.txt, sitemap.xml, llms.txt
//   4. generate public/sw.js with a content-hash version and precache list
//   5. check the initial-load budget (< 500 KB)
// Usage: node tools/build.mjs [--docs]   (SITE_URL=https://example.org)

import fs from 'node:fs';
import { geckoSVG } from '../public/js/mascot.js';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { setModes, recommend, modeLink } from '../public/js/modes.js';
import { formatHouseDate } from '../public/js/util.js';
import { carouselSets, carouselHash } from './carousel.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUB = path.join(ROOT, 'public');
const errors = [];
const warnings = [];
const err = (m) => errors.push(m);
const warn = (m) => warnings.push(m);

const readJSON = (rel) => {
  const file = path.join(PUB, rel);
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    err(`${rel}: invalid JSON (${e.message})`);
    return null;
  }
};

// ---------------------------------------------------------------- content
const config = readJSON('content/config.json');
const pkgVersion = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
const strings = readJSON('content/strings.json');
const itemsFile = readJSON('content/items.json');
// The mode registry (config.json → modes); every per-mode file, page and
// string below is derived from it.
const MODES = config.modes || [];
const MODE_IDS = MODES.map((m) => m.id);
setModes(MODES);
const capM = (id) => id.charAt(0).toUpperCase() + id.slice(1);
const roomsFile = readJSON('content/rooms.json');
const sourcesFile = readJSON('content/sources.json');
const checklists = readJSON('content/checklists.json');
const helplines = readJSON('content/helplines.json');
// Text for the carousel images and /posts only; the game never loads it.
const carousel = readJSON('content/carousel.json');
// The home check and family plan card (/?open=kit, /?open=plan), loaded on open.
const kitFile = readJSON('content/kit.json');
if (errors.length) finish();

const spritesSvg = fs.readFileSync(path.join(PUB, 'art/sprites.svg'), 'utf8');
const spriteIds = new Set([...spritesSvg.matchAll(/<symbol id="s-([\w-]+)"/g)].map((m) => m[1]));
const sources = sourcesFile.sources;
const rooms = roomsFile.rooms;
const roomById = new Map(rooms.map((r) => [r.id, r]));
const enabledRooms = rooms.filter((r) => r.enabled);
const LANGS = ['th', 'en'];
const TIP_MAX = 80;

for (const r of enabledRooms) {
  if (!r.art || !fs.existsSync(path.join(PUB, r.art))) err(`rooms.json: room "${r.id}" is enabled but art "${r.art}" is missing`);
  const ids = new Set();
  for (const s of r.slots) {
    if (ids.has(s.id)) err(`rooms.json: duplicate slot id ${s.id}`);
    ids.add(s.id);
    if (!(s.x >= 0 && s.x <= 360 && s.y >= 0 && s.y <= 600)) err(`rooms.json: slot ${s.id} is outside the 360x600 scene`);
  }
}

const text = (obj, where) => {
  for (const l of LANGS) if (!obj || typeof obj[l] !== 'string' || !obj[l].trim()) err(`${where}: missing ${l} text`);
};

const checkChoices = (choices, where) => {
  if (!Array.isArray(choices) || choices.length < 2 || choices.length > 3) err(`${where}: needs 2–3 choices`);
  const correct = (choices || []).filter((c) => c.correct).length;
  if (correct !== 1) err(`${where}: exactly one choice must have "correct": true (found ${correct})`);
  (choices || []).forEach((c, i) => {
    text(c.label, `${where} choice ${i + 1} label`);
    if (!c.correct) text(c.feedback, `${where} choice ${i + 1} feedback`);
  });
};

const ids = new Set();
const thing = (it, where, kind) => {
  if (ids.has(it.id)) err(`${where}: duplicate id`);
  ids.add(it.id);
  if (!MODE_IDS.includes(it.mode)) err(`${where}: mode must be one of ${MODE_IDS.join(', ')}`);
  const room = roomById.get(it.room);
  if (!room) return err(`${where}: unknown room "${it.room}"`);
  text(it.name, `${where} name`);
  if (!room.enabled) return; // future rooms only need text for now
  if (!spriteIds.has(it.sprite)) err(`${where}: sprite "s-${it.sprite}" not found in art/sprites.svg`);
  if (it.doneSprite && !spriteIds.has(it.doneSprite)) err(`${where}: doneSprite "s-${it.doneSprite}" not found`);
  if (!Array.isArray(it.size) || it.size.length !== 2) err(`${where}: size must be [width, height]`);
  const fits = room.slots.some((s) => it.slots?.some((t) => s.tags.includes(t)));
  if (!fits) err(`${where}: no slot in room "${it.room}" has any of the tags ${JSON.stringify(it.slots)}`);
};

for (const it of itemsFile.items) {
  const where = `items.json ${it.id}`;
  thing(it, where, 'item');
  text(it.context, `${where} context`);
  checkChoices(it.choices, where);
  for (const variant of [it, it.wet].filter(Boolean)) {
    const w = variant === it ? where : `${where} (wet)`;
    text(variant.tip, `${w} tip`);
    text(variant.why, `${w} why`);
    for (const l of LANGS) {
      const len = [...(variant.tip?.[l] || '')].length;
      if (len > TIP_MAX) err(`${w}: ${l} tip is ${len} characters (max ${TIP_MAX})`);
    }
  }
  if (it.wet) {
    text(it.wet.context, `${where} wet context`);
    checkChoices(it.wet.choices, `${where} wet`);
  }
  for (const s of [...(it.sources || []), ...(it.wet?.sources || [])]) if (!sources[s]) err(`${where}: unknown source "${s}"`);
  if (!['verified', 'partial', 'unverified'].includes(it.verify)) err(`${where}: verify must be verified/partial/unverified`);
  if (it.verify === 'unverified') warn(`${where}: marked unverified — confirm with an agency before launch`);
  if (it.pair && !itemsFile.items.some((x) => x.id === it.pair)) err(`${where}: pair "${it.pair}" not found`);
  if (!(config.topics || []).includes(it.topic)) err(`${where}: topic "${it.topic}" must be one of config.json topics (${(config.topics || []).join(', ')})`);
}
// Topics group the lessons in the safety book, the tip card and /learn.
for (const tp of config.topics || []) {
  for (const l of LANGS) if (!strings[l]?.[`topic_${tp}`]) err(`strings.json: ${l}.topic_${tp} is missing`);
  if (!itemsFile.items.some((it) => it.topic === tp)) warn(`config.json: topic "${tp}" has no items`);
}
if (config.featuredTopic != null && !(config.topics || []).includes(config.featuredTopic)) err(`config.json: featuredTopic "${config.featuredTopic}" must be null or one of the topics`);
// Hand-set switches end by themselves on their end date (modes.js → switchOn),
// so a forgotten one can't keep a flood warning on the start screen in December.
const realDay = (s) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s || '')) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
};
const TODAY = new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10); // Bangkok
// v1.14.0: the hand-set rain switch is gone (a switch can't know whether rain is
// coming where the reader lives; that is ภัยรอบบ้าน's job). A config that still
// carries it fails, so an old copy can't bring the claim back.
for (const k of ['rainWarningActive', 'rainWarningUntil']) if (k in config) err(`config.json: ${k} was removed in v1.14.0 (the start screen states no live conditions; link riskAppUrl instead)`);
for (const [flag, until] of [['featuredTopic', 'featuredTopicUntil']]) {
  const u = config[until];
  if (u != null && !realDay(u)) err(`config.json: ${until} must be a real date YYYY-MM-DD (found ${JSON.stringify(u)})`);
  else if (config[flag] && u == null) warn(`config.json: ${flag} is on with no ${until}, so it stays on until someone turns it off`);
  else if (config[flag] && u < TODAY) warn(`config.json: ${until} (${u}) has passed, so ${flag} is off; turn it off or give a new end date`);
}
// v1.18.5: a lesson's start date (house.js → notYet) is a real Bangkok date.
for (const it of itemsFile.items) if (it.from != null && !realDay(it.from)) err(`items.json ${it.id}: from must be a real date YYYY-MM-DD (found ${JSON.stringify(it.from)})`);
for (const d of itemsFile.decoys) {
  thing(d, `items.json decoy ${d.id}`, 'decoy');
  text(d.note, `items.json decoy ${d.id} note`);
}

// Every mode needs its registry fields, round settings, strings and a checklist.
const PER_MODE_STRINGS = ['mode', 'hero', 'challenge', 'howto', 'howtoTitle', 'geckoStart', 'result', 'shareText', 'checklistTab', 'rank'];
const PER_MODE_OG = ['challengeTitle', 'challengeDesc', 'challengeLine', 'checklistTitle'];
if (MODES.length < 2) err('config.json: modes must list the playable modes');
if (new Set(MODES.map((m) => m.code)).size !== MODES.length) err('config.json: every mode needs its own one-letter code');
for (const m of MODES) {
  if (!/^[a-z]{3,12}$/.test(m.id || '') || !/^[a-z]$/.test(m.code || '')) err(`config.json: mode ${JSON.stringify(m.id)} needs an id (a–z) and a one-letter code`);
  if (!config.round?.[m.id]?.seconds) err(`config.json: round.${m.id}.seconds is missing`);
  if (m.threat && !config.round?.[m.id]?.[m.threat]) err(`config.json: round.${m.id}.${m.threat} keyframes are missing`);
  // A power cut counts story hours over the round; items go bad after lostAfter hours.
  if (m.threat === 'dark' && !(config.round?.[m.id]?.hours > 0)) err(`config.json: round.${m.id}.hours (the power cut's length in story hours) is missing`);
  for (const it of itemsFile.items.filter((x) => x.mode === m.id && x.lostAfter != null)) {
    if (m.threat !== 'dark') err(`items.json ${it.id}: lostAfter only works in a power-cut mode (threat "dark")`);
    else if (!(it.lostAfter > 0 && it.lostAfter < config.round[m.id].hours)) err(`items.json ${it.id}: lostAfter must be between 0 and round.${m.id}.hours (${config.round[m.id].hours})`);
  }
  if (m.threat === 'dark' && !itemsFile.items.some((x) => x.mode === m.id && x.lostAfter != null)) warn(`config.json: mode ${m.id} has a power cut but no item with lostAfter`);
  for (const l of LANGS) for (const k of PER_MODE_STRINGS) if (strings[l]?.[`${k}${capM(m.id)}`] == null) err(`strings.json: ${l}.${k}${capM(m.id)} is missing`);
  for (const l of LANGS) if (strings[l]?.[`mode${capM(m.id)}Desc`] == null) err(`strings.json: ${l}.mode${capM(m.id)}Desc is missing`);
  for (const [name, tbl] of [['og', strings.og], ['ogEn', strings.ogEn]]) for (const k of PER_MODE_OG) if (!tbl?.[`${k}${capM(m.id)}`]) err(`strings.json: ${name}.${k}${capM(m.id)} is missing`);
  for (const l of LANGS) if (!strings.seo?.[l]?.[`section${capM(m.id)}`]) err(`strings.json: seo.${l}.section${capM(m.id)} is missing`);
  if (!(m.months || []).every((n) => Number.isInteger(n) && n >= 1 && n <= 12)) err(`config.json: mode ${m.id} months must be 1–12`);
  if (m.topic && !(config.topics || []).includes(m.topic)) err(`config.json: mode ${m.id} topic "${m.topic}" is not in topics`);
  if (m.link && !/^https:\/\//.test(m.link)) err(`config.json: mode ${m.id} link must start with https://`);
  // The start screen's static buttons (first paint) must match the registry.
  if (!fs.readFileSync(path.join(PUB, 'index.html'), 'utf8').includes(`data-mode="${m.id}"`)) err(`index.html: no start button for mode "${m.id}"`);
}

// Every hazard has a page at /<slug> (+ /en/<slug>). Slugs end up in shared
// links and search results, so they never change once published.
const HAZARDS = config.hazards || {};
const carouselPartial = [];
// The tools outside the round, each with a page of its own (/kit, /plan, /fridge…).
// Since v1.12.0 the list is config.json → tools (id, icon, group); /tools lists them all.
const TOOL_IDS = (config.tools || []).map((x) => x.id);
const KNOWN_TOOLS = ['kit', 'plan', 'fridge', 'air', 'mask', 'hot', 'water', 'tank', 'info', 'safe', 'bag'];
const RESERVED = new Set(['uv', 'c', 'checklist', 'en', 'learn', 'api', 'js', 'css', 'content', 'art', 'fonts', 'icons', 'og', 'share', 'index', 'sw', 'robots', 'sitemap', 'llms', 'manifest', 'posts', 'tools', ...KNOWN_TOOLS]);
{
  const seen = new Set();
  for (const x of config.tools || []) {
    if (!KNOWN_TOOLS.includes(x.id)) err(`config.json tools: "${x.id}" has no code (one of ${KNOWN_TOOLS.join(', ')})`);
    if (seen.has(x.id)) err(`config.json tools: "${x.id}" is listed twice`);
    seen.add(x.id);
    if (!x.icon) err(`config.json tools ${x.id}: no icon`);
    if (!['home', 'now'].includes(x.group)) err(`config.json tools ${x.id}: group must be home or now`);
    for (const l of LANGS) for (const k of [`hub${capM(x.id)}`, `hub${capM(x.id)}Sub`]) if (!strings[l]?.[k]) err(`strings.json: ${l}.${k} is missing (the tool's name on the start screen and /tools)`);
    for (const l of LANGS) for (const k of ['PageTitle', 'PageDesc', 'PageH1', 'PageIntro', 'PageCta', 'PageList']) if (!strings.seo?.[l]?.[`${x.id}${k}`]) err(`strings.json: seo.${l}.${x.id}${k} is missing`);
  }
  for (const k of KNOWN_TOOLS) if (!seen.has(k)) err(`config.json tools: "${k}" is missing`);
  const hub = config.hub || {};
  for (const id of hub.always || []) if (!seen.has(id)) err(`config.json hub.always: "${id}" is not a tool`);
  for (const [m, ids] of Object.entries(hub.season || {})) {
    if (!MODES.some((x) => x.id === m)) err(`config.json hub.season: "${m}" is not a mode`);
    if (!Array.isArray(ids) || ids.length !== 2) err(`config.json hub.season.${m}: needs exactly two tools (the start screen has two tiles for them)`);
    for (const id of ids || []) if (!seen.has(id) || (hub.always || []).includes(id)) err(`config.json hub.season.${m}: "${id}" is not a tool, or is already always shown`);
  }
  for (const m of MODES) if (!hub.season?.[m.id]) err(`config.json hub.season: no tiles for the mode "${m.id}"`);
}
// "What to do" guides (config.json → guides), in the order the app shows them.
const GUIDES = config.guides || [];
const GUIDE_IDS = GUIDES.map((g) => g.id);
const slugSeen = new Set();
for (const h of new Set(MODES.map((m) => m.hazard))) if (!HAZARDS[h]) err(`config.json: hazards.${h} is missing (every hazard needs a page slug)`);
for (const [h, v] of Object.entries(HAZARDS)) {
  const slug = v?.slug || '';
  if (!MODES.some((m) => m.hazard === h) && !GUIDES.some((g) => g.hazard === h)) err(`config.json: hazards.${h} has no mode and no guide`);
  if (!/^[a-z0-9][a-z0-9-]{1,30}$/.test(slug)) err(`config.json: hazards.${h}.slug must be lowercase letters, digits or "-"`);
  else if (slugSeen.has(slug)) err(`config.json: hazards slug "${slug}" is used twice`);
  else if (RESERVED.has(slug) || fs.existsSync(path.join(PUB, slug))) err(`config.json: hazards slug "${slug}" clashes with a site path`);
  slugSeen.add(slug);
  for (const l of LANGS) for (const k of ['Nav', 'Title', 'Desc', 'H1', 'Intro']) if (!strings.seo?.[l]?.[`hazard${capM(h)}${k}`]) err(`strings.json: seo.${l}.hazard${capM(h)}${k} is missing`);
  // Links on the hazard page to the tools (/?open=kit, /?open=plan, /?open=fridge).
  for (const tool of v?.tools || []) {
    if (!TOOL_IDS.includes(tool)) err(`config.json: hazards.${h}.tools: "${tool}" is not one of ${TOOL_IDS.join(', ')}`);
    for (const l of LANGS) if (!strings.seo?.[l]?.[`tool${capM(tool)}`]) err(`strings.json: seo.${l}.tool${capM(tool)} is missing`);
  }
  // The lessons in the hazard's carousel post (carousel.json → sets; share/carousel/<slug>/NN.jpg).
  const car = carousel?.sets?.[h] || [];
  if (car.length > 8) err(`carousel.json: sets.${h} has ${car.length} lessons (at most 8, so a post stays short)`);
  for (const id of car) {
    const it = itemsFile.items.find((x) => x.id === id);
    if (!it) err(`carousel.json: sets.${h}: no item "${id}"`);
    else if (MODES.find((m) => m.id === it.mode)?.hazard !== h) err(`carousel.json: sets.${h}: "${id}" belongs to another hazard`);
    else if (!roomById.get(it.room)?.enabled || it.enabled === false) err(`carousel.json: sets.${h}: "${id}" is not playable`);
  }
  // Not a warning (it stays until a Thai review): the build's posts line lists them.
  const unverified = car.filter((id) => itemsFile.items.find((x) => x.id === id)?.verify !== 'verified');
  if (unverified.length) carouselPartial.push(`${h} ${unverified.length} ⚠️`);
  if (car.length) for (const l of LANGS) for (const k of [`cover${capM(h)}Title`, `cover${capM(h)}Sub`, `caption${capM(h)}`]) if (!carousel?.[l]?.[k]) err(`carousel.json: ${l}.${k} is missing`);
}
for (const h of Object.keys(carousel?.sets || {})) if (!HAZARDS[h]) err(`carousel.json: sets.${h} is not a hazard in config.json`);
for (const l of LANGS) for (const k of ['swipe', 'doLabel', 'whyLabel', 'sourceLabel', 'ctaTitle', 'ctaSub', 'helpLabel', 'postsTitle', 'postsIntro', 'postsCopy', 'postsCopied', 'postsImages', 'toolsTitle', 'toolsIntro', 'toolCaption']) if (!carousel?.[l]?.[k]) err(`carousel.json: ${l}.${k} is missing`);

// A game mode's checklist sums up its sourced lessons. A guide with no game yet
// (quake, heat, storm, landslide) has no lessons behind it, so every line
// carries its own sources and verify flag, and a phase (before, during, after).
const guideSeen = new Set();
for (const g of GUIDES) {
  // The gecko's accessory on its pictures (mascot.js → PROPS); a guide with a game uses its mode's.
  if (g.prop != null && !['hood', 'torch', 'mask', 'firehat', 'helmet', 'sunhat'].includes(g.prop)) err(`config.json guides ${g.id}: prop "${g.prop}" isn't one the gecko has`);
  const where = `config.json: guides "${g.id}"`;
  if (guideSeen.has(g.id)) err(`${where} is listed twice`);
  guideSeen.add(g.id);
  if (!HAZARDS[g.hazard]) err(`${where}: hazard "${g.hazard}" is not in hazards`);
  if (!g.icon) err(`${where}: no icon`);
  // "Power off right now?": a guide can open a tool first (config.json → guides[].now).
  // A guide may list its own tools (the two flood guides differ, v1.13.0); else its hazard's.
  if (g.tools != null && (!Array.isArray(g.tools) || !g.tools.length || g.tools.some((x) => !TOOL_IDS.includes(x)))) err(`${where}: tools must be a list of tools (${TOOL_IDS.join(', ')})`);
  if (g.now != null) {
    if (!TOOL_IDS.includes(g.now)) err(`${where}: now "${g.now}" is not a tool`);
    for (const l of LANGS) if (!strings[l]?.[`guideNow${capM(g.now)}`]) err(`strings.json: ${l}.guideNow${capM(g.now)} is missing`);
  }
  if (g.calls != null) {
    if (!Array.isArray(g.calls) || !g.calls.length || g.calls.length > 4) err(`${where}: calls must list 1–4 helpline numbers`);
    for (const n of g.calls || []) if (!helplines.helplines.some((x) => x.number === n)) err(`${where}: calls "${n}" is not in helplines.json`);
  }
  const mode = MODES.find((m) => m.id === g.id);
  if (mode && mode.hazard !== g.hazard) err(`${where}: the mode's hazard is "${mode.hazard}"`);
  for (const l of LANGS) if (!strings[l]?.[`guide${capM(g.id)}`]) err(`strings.json: ${l}.guide${capM(g.id)} is missing`);
  if (!strings.og?.[`checklistTitle${capM(g.id)}`] || !strings.ogEn?.[`checklistTitle${capM(g.id)}`]) err(`strings.json: og/ogEn.checklistTitle${capM(g.id)} is missing`);
  const list = checklists[g.id];
  if (!list) { err(`checklists.json: "${g.id}" is missing (it is in config.json → guides)`); continue; }
  for (const [p, nm] of Object.entries(list.phaseNames || {})) {
    if (!list.items.some((x) => x.phase === p)) err(`checklists.json ${g.id}: phaseNames.${p} names a phase no line has`);
    for (const l of LANGS) if (!nm?.[l]) err(`checklists.json ${g.id}: phaseNames.${p}.${l} is missing`);
  }
  if (mode) continue; // checked with the modes below
  if (list.items.length !== 10) err(`checklists.json: "${g.id}" must have exactly 10 items`);
  let last = 0;
  list.items.forEach((x, i) => {
    const w = `checklists.json ${g.id} #${i + 1}`;
    text(x, w);
    if (x.sprite && !spriteIds.has(x.sprite)) err(`${w}: sprite "${x.sprite}" not found`);
    const ph = ['before', 'during', 'after'].indexOf(x.phase);
    if (ph < 0) err(`${w}: phase must be before, during or after`);
    else if (ph < last) err(`${w}: phases go before → during → after`);
    else last = ph;
    if (!x.sources?.length) err(`${w}: a guide with no game needs a source on every line`);
    for (const s of x.sources || []) if (!sources[s]) err(`${w}: unknown source "${s}"`);
    if (!['verified', 'partial'].includes(x.verify)) err(`${w}: verify must be verified or partial`);
    else if (x.verify === 'partial' && !x.verifyNote) err(`${w}: partial needs a verifyNote`);
    if ([...(x.th || '')].length > 48) warn(`${w}: the Thai line is ${[...x.th].length} characters (about 45 fit two lines on the picture)`);
  });
}
for (const id of Object.keys(checklists).filter((k) => !k.startsWith('_'))) if (!GUIDES.some((g) => g.id === id)) err(`checklists.json: "${id}" is not in config.json → guides`);
// The owner's alert: a guide to the top of the start screen, always with an end date.
const ALERT = config.alert || {};
if (ALERT.guide != null) {
  if (!GUIDE_IDS.includes(ALERT.guide)) err(`config.json: alert.guide "${ALERT.guide}" is not a guide`);
  if (!realDay(ALERT.until)) err('config.json: alert.until must be a real date YYYY-MM-DD (an alert always ends by itself)');
  else if (ALERT.until < TODAY) warn(`config.json: alert.until (${ALERT.until}) has passed, so the alert is off; clear it or give a new end date`);
  // v1.14.0: a hand-set alert says something is happening, so it names the agency's notice it rests on.
  if (!/^https:\/\/\S+$/.test(ALERT.source || '')) err('config.json: alert.source must be the https link of the agency notice the alert rests on');
  // v1.18.4 (#83 A8): the card says who issued it, and where if the notice names an area.
  if (!LANGS.every((l) => typeof ALERT.by?.[l] === 'string' && ALERT.by[l].trim())) err('config.json: alert.by must name the agency in both languages, e.g. { "th": "ปภ.", "en": "DDPM" }');
  if (ALERT.area != null && !LANGS.every((l) => typeof ALERT.area?.[l] === 'string' && ALERT.area[l].trim())) err('config.json: alert.area, when set, must name the area in both languages');
}
// Thai words that never break across lines (util.js → keepWords). Short, Thai
// only: a long glued run could stop a narrow line from breaking at all.
{
  const KEEP = config.keepTogether || [];
  if (!Array.isArray(KEEP)) err('config.json: keepTogether must be a list of Thai words');
  else {
    const allTh = JSON.stringify([strings.th, itemsFile, checklists, readJSON('content/kit.json')]);
    const seen = new Set();
    for (const w of KEEP) {
      if (typeof w !== 'string' || !/^[฀-๿]{2,14}$/.test(w)) err(`config.json: keepTogether "${w}" must be 2–14 Thai letters`);
      else if (seen.has(w)) err(`config.json: keepTogether "${w}" is listed twice`);
      else if (!allTh.includes(w)) warn(`config.json: keepTogether "${w}" appears in no Thai text; remove it`);
      seen.add(w);
    }
  }
}

for (const mode of MODE_IDS) {
  const n = itemsFile.items.filter((i) => i.mode === mode && roomById.get(i.room)?.enabled).length;
  if (n < config.round.targetsMax) warn(`only ${n} playable ${mode} items for up to ${config.round.targetsMax} targets per round`);
  const list = checklists[mode];
  if (!list || list.items.length !== 10) err(`checklists.json: "${mode}" must have exactly 10 items`);
  else list.items.forEach((x, i) => {
    text(x, `checklists.json ${mode} #${i + 1}`);
    if (x.sprite && !spriteIds.has(x.sprite)) err(`checklists.json ${mode} #${i + 1}: sprite "${x.sprite}" not found`);
  });
}
for (const h of helplines.helplines) {
  if (!/^\d{3,5}$/.test(h.number)) err(`helplines.json: bad number "${h.number}"`);
  if (h.source && !sources[h.source]) err(`helplines.json ${h.number}: unknown source "${h.source}"`);
  if (!h.short?.th || !h.short?.en) err(`helplines.json ${h.number}: needs a short name in th and en (shown under the number)`);
}
for (const [id, s] of Object.entries(sources)) {
  if (!/^https?:\/\//.test(s.url || '')) err(`sources.json ${id}: url must start with http(s)://`);
}
const keysTh = Object.keys(strings.th || {});
const keysEn = new Set(Object.keys(strings.en || {}));
for (const k of keysTh) if (!keysEn.has(k)) warn(`strings.json: "${k}" has no English text`);

const isPlaceholder = (u) => !u || /\[[A-Z_]+\]/.test(u);
// An empty forecastAppUrl is a choice: FloodWatch has said it closes after its handover to ONWR, and then the
// rivers' link goes with it (every FloodWatch button hides; ภัยรอบบ้าน's link stays). Only a [PLACEHOLDER] warns.
if (config.forecastAppUrl && isPlaceholder(config.forecastAppUrl)) warn('config.json: forecastAppUrl is still a placeholder (the rivers\' link stays hidden)');
// ภัยรอบบ้าน (Thai Risk): "what is happening now" at the reader's subdistrict (v1.14.0). Its English is at /en.
if (!/^https:\/\/[^\s/]+\/$/.test(config.riskAppUrl || '')) err('config.json: riskAppUrl must be an https address ending in / (ภัยรอบบ้าน, the sister app for what is happening now)');
const riskUrl = (lang) => (lang === 'en' ? `${config.riskAppUrl}en` : config.riskAppUrl);

// The home check: every item and plan field is sourced; every number in a
// quantity appears in one of its sources' title or note, so a count can't be
// made up; both languages everywhere.
{
  const flagIds = new Set((kitFile.flags || []).map((f) => f.id));
  const seenKit = new Set();
  for (const f of kitFile.flags || []) text(f.label, `kit.json flag ${f.id}`);
  for (const it of kitFile.items || []) {
    const where = `kit.json item ${it.id}`;
    if (seenKit.has(it.id)) err(`${where}: duplicate id`);
    seenKit.add(it.id);
    text(it.label, where);
    if (it.for && !flagIds.has(it.for)) err(`${where}: "for" must be one of ${[...flagIds].join(', ')}`);
    if (!['verified', 'partial'].includes(it.verify)) err(`${where}: verify must be verified or partial`);
    if (!(it.sources || []).length) err(`${where}: needs sources`);
    for (const sid of it.sources || []) if (!sources[sid]) err(`${where}: unknown source "${sid}"`);
    const said = (it.sources || []).map((sid) => `${sources[sid]?.title || ''} ${sources[sid]?.note || ''}`).join(' ');
    for (const k of ['perPersonPerDay', 'perPerson', 'days']) {
      const v = it.qty?.[k];
      if (v == null) continue;
      if (!(Number.isInteger(v) && v > 0)) err(`${where}: qty.${k} must be a whole number`);
      else if (v > 1 && !new RegExp(`(^|[^0-9])${v}([^0-9]|$)`).test(said)) err(`${where}: qty.${k} = ${v} is not in any of its sources' title or note`);
    }
    // English may leave a unit out ("3 (one each)"), Thai always counts with one ("3 อัน").
    if (it.qty?.unit && !it.qty.unit.th) err(`${where}: qty.unit needs Thai`);
  }
  for (const f of kitFile.plan || []) {
    const where = `kit.json plan field ${f.id}`;
    text(f.label, where);
    text(f.placeholder, `${where} placeholder`);
    if (!(f.max > 0 && f.max <= 80)) err(`${where}: max must be 1–80 characters`);
    if (f.hint) {
      text(f.hint, `${where} hint`);
      if (!(f.sources || []).length) err(`${where}: a hint needs sources`);
      for (const sid of f.sources || []) if (!sources[sid]) err(`${where}: unknown source "${sid}"`);
    }
  }
  const uiTh = Object.keys(kitFile.ui?.th || {});
  for (const k of uiTh) if (!kitFile.ui?.en?.[k]) err(`kit.json: ui.en.${k} is missing`);
  // The fridge in a power cut (v1.10.0): every hour figure is in one of its
  // sources' title or note, like the home check's amounts; since v1.11.0 so is
  // every other number in its texts (28 days, 30°C), and each food's verdict
  // comes from a chart row (discard or keep; refreeze or discard in the freezer).
  const F = kitFile.fridge;
  if (!F) err('kit.json: fridge is missing');
  else {
    const fz = new Set((F.freezer || []).map((x) => x.id));
    const saidBy = (ids) => (ids || []).map((sid) => `${sources[sid]?.title || ''} ${sources[sid]?.note || ''}`).join(' ');
    const numIn = (v, said) => new RegExp(`(^|[^0-9])${v}([^0-9]|$)`).test(said);
    const numbersSaid = (x, where, said) => {
      for (const t of [x?.th, x?.en]) for (const m of String(t || '').replace(/\{\w+\}/g, '').match(/\d+/g) || []) if (Number(m) > 1 && !numIn(m, said)) err(`${where}: ${m} is not in any of its sources' title or note`);
    };
    const cited = (x, where) => {
      if (!['verified', 'partial'].includes(x.verify)) err(`${where}: verify must be verified or partial`);
      if (!(x.sources || []).length) err(`${where}: needs sources`);
      for (const sid of x.sources || []) if (!sources[sid]) err(`${where}: unknown source "${sid}"`);
    };
    for (const x of F.freezer || []) text(x.label, `kit.json fridge.freezer ${x.id}`);
    for (const p of F.parts || []) {
      const where = `kit.json fridge part ${p.id}`;
      for (const k of ['label', 'over']) text(p[k], `${where} ${k}`);
      for (const k of ['ok', 'soon', 'over', ...(p.overAs ? [p.overAs] : [])]) text(p.say?.[k], `${where} say.${k}`);
      if (p.overAs && p.overAs !== 'check') err(`${where}: overAs can only be check (no "throw it out" for medicine)`);
      if (!p.cond && !p.ok) err(`${where}: needs cond (the condition, e.g. "if the door stays shut") or ok (its own line)`);
      for (const k of ['cond', 'ok', 'note', 'tip']) if (p[k]) text(p[k], `${where} ${k}`);
      if (p.tip && !['soon', 'always'].includes(p.tipAt)) err(`${where}: tipAt must be soon or always`);
      if (p.if && !['med', 'milk'].includes(p.if)) err(`${where}: "if" can only be med or milk`);
      cited(p, where);
      const said = saidBy(p.sources);
      const nums = [p.hours, ...Object.values(p.hoursBy || {}), p.days].filter((v) => v != null);
      if (nums.length !== 1 + (p.hoursBy ? Object.keys(p.hoursBy).length - 1 : 0)) err(`${where}: give one of hours, hoursBy or days`);
      for (const v of nums) {
        if (!(Number.isInteger(v) && v > 0)) err(`${where}: ${v} must be a whole number`);
        else if (v > 1 && !numIn(v, said)) err(`${where}: ${v} is not in any of its sources' title or note`);
      }
      for (const k of ['label', 'cond', 'ok', 'note', 'tip', 'over']) numbersSaid(p[k], `${where} ${k}`, said);
      for (const k of Object.keys(p.say || {})) numbersSaid(p.say[k], `${where} say.${k}`, said);
      if (p.hoursBy) for (const k of Object.keys(p.hoursBy)) if (!fz.has(k)) err(`${where}: hoursBy.${k} is not a freezer option`);
      if (p.hoursBy && [...fz].some((k) => p.hoursBy[k] == null)) err(`${where}: hoursBy needs every freezer option`);
    }
    for (const id of ['fridge', 'freezer']) if (!(F.parts || []).some((p) => p.id === id)) err(`kit.json fridge: the ${id} part is missing (the foods hang on it)`);
    const ids = new Set();
    for (const f of F.foods || []) {
      const where = `kit.json fridge food ${f.id}`;
      if (ids.has(`f:${f.id}`)) err(`${where}: duplicate id`);
      ids.add(`f:${f.id}`);
      text(f.label, where);
      text(f.short, `${where} short`);
      if (!['discard', 'keep'].includes(f.after)) err(`${where}: after must be discard or keep (the chart's verdict)`);
      cited(f, where);
    }
    for (const f of F.frozen || []) {
      const where = `kit.json fridge frozen ${f.id}`;
      if (ids.has(`z:${f.id}`)) err(`${where}: duplicate id`);
      ids.add(`z:${f.id}`);
      text(f.label, where);
      for (const k of ['crystals', 'thawed']) if (!['refreeze', 'discard'].includes(f[k])) err(`${where}: ${k} must be refreeze or discard (the chart's verdict)`);
      cited(f, where);
    }
    if (!(F.foods || []).some((f) => f.after === 'discard') || !(F.foods || []).some((f) => f.after === 'keep')) err('kit.json fridge.foods: needs foods to throw out and foods to keep');
    for (const [i, a] of (F.always || []).entries()) {
      text(a.text, `kit.json fridge.always[${i}]`);
      if (!(a.sources || []).length) err(`kit.json fridge.always[${i}]: needs sources`);
      for (const sid of a.sources || []) if (!sources[sid]) err(`kit.json fridge.always[${i}]: unknown source "${sid}"`);
    }
  }
  // Dust today (v1.10.0): the levels rise in order, end open, and every band
  // edge (µg/m³ and AQI) is in the sources of that level's lines; every line
  // has a source; who is at home maps onto the home check's answers.
  const A = kitFile.air;
  if (!A) err('kit.json: air is missing');
  else {
    const said = (ids) => ids.map((sid) => `${sources[sid]?.title || ''} ${sources[sid]?.note || ''}`).join(' ');
    const has = (txt, v) => new RegExp(`(^|[^0-9.])${String(v).replace('.', '\\.')}([^0-9]|$)`).test(txt);
    for (const x of A.units || []) text(x.label, `kit.json air.units ${x.id}`);
    const unitIds = (A.units || []).map((x) => x.id);
    let prev = {};
    for (const [i, l] of (A.levels || []).entries()) {
      const where = `kit.json air level ${l.id}`;
      const last = i === A.levels.length - 1;
      text(l.label, where);
      if (!/^#[0-9A-Fa-f]{6}$/.test(l.colour || '')) err(`${where}: colour must be #RRGGBB`);
      const lines = [...(l.all || []), ...(l.risk || []), ...(l.chronic || [])];
      if (!(l.all || []).length) err(`${where}: needs at least one line for everyone`);
      for (const x of lines) {
        text(x, `${where} line`);
        if (!(x.sources || []).length) err(`${where}: "${x.th}" needs sources`);
        for (const sid of x.sources || []) if (!sources[sid]) err(`${where}: unknown source "${sid}"`);
      }
      const bandSrc = said([...new Set(lines.flatMap((x) => x.sources || []))]);
      for (const unit of unitIds) {
        const v = l[unit];
        if (last ? v != null : !(typeof v === 'number' && v > (prev[unit] ?? -1))) err(`${where}: ${unit} must ${last ? 'be null (the top level is open)' : 'rise from the level before'}`);
        if (v != null && !has(bandSrc, unit === 'pm' ? v.toFixed(1) : v)) err(`${where}: ${unit} ${v} is not in the sources of its lines`);
      }
      prev = l;
    }
    // v1.11.1: the levels that say "wear a mask" (mask: true) bring the line on who must not.
    if ((A.levels || []).some((l) => [...(l.all || []), ...(l.risk || []), ...(l.chronic || [])].some((x) => x.mask))) {
      const b = A.baby;
      if (!b) err('kit.json air: lines say "wear a mask" (mask: true) but there is no baby line (children under 2 wear none)');
      else {
        text(b, 'kit.json air.baby');
        if (!['verified', 'partial'].includes(b.verify)) err('kit.json air.baby: verify must be verified or partial');
        if (b.verify === 'partial' && !b.verifyNote) err('kit.json air.baby: a partial line needs a verifyNote');
        if (!(b.sources || []).length) err('kit.json air.baby: needs sources');
        for (const sid of b.sources || []) if (!sources[sid]) err(`kit.json air.baby: unknown source "${sid}"`);
        const bs = said(b.sources || []);
        for (const t of [b.th, b.en]) for (const m of String(t || '').match(/\d+/g) || []) if (!has(bs, m)) err(`kit.json air.baby: ${m} is not in any of its sources' title or note`);
      }
    }
    for (const x of (A.levels || []).flatMap((l) => [...(l.all || []), ...(l.risk || []), ...(l.chronic || [])])) if (x.mask && !/หน้ากาก/.test(x.th)) err(`kit.json air: "${x.th}" has mask: true but says nothing about a mask`);
    for (const x of (A.levels || []).flatMap((l) => [...(l.all || []), ...(l.risk || []), ...(l.chronic || [])])) if (!x.mask && /หน้ากาก/.test(x.th)) err(`kit.json air: "${x.th}" talks about a mask: mark it mask: true so the under-2 line follows`);
    for (const g of A.groups || []) {
      text(g.label, `kit.json air group ${g.id}`);
      if (g.from && !(kitFile.flags || []).some((f) => f.id === g.from)) err(`kit.json air group ${g.id}: from "${g.from}" is not a home-check answer`);
    }
  }
}

// Which mask (v1.12.0, kit.json → mask): every line sourced, every number in
// it (N95, 3 layers, 2 years, 199, 1669…) in one of its sources' title or note;
// each situation answers; the who list maps onto the PCD's at-risk people.
{
  const M = kitFile.mask;
  const said = (ids) => (ids || []).map((sid) => `${sources[sid]?.title || ''} ${sources[sid]?.note || ''}`).join(' ');
  const line = (x, where) => {
    text(x, where);
    if (!['verified', 'partial'].includes(x.verify)) err(`${where}: verify must be verified or partial`);
    if (x.verify === 'partial' && !x.verifyNote) err(`${where}: a partial line needs a verifyNote`);
    if (!(x.sources || []).length) err(`${where}: needs sources`);
    for (const sid of x.sources || []) if (!sources[sid]) err(`${where}: unknown source "${sid}"`);
    const ss = said(x.sources);
    for (const t of [x.th, x.en]) for (const m of String(t || '').replace(/\{\w+\}/g, '').match(/\d+/g) || []) if (!new RegExp(`(^|[^0-9])${m}([^0-9]|$)`).test(ss)) err(`${where}: ${m} is not in any of its sources' title or note`);
  };
  if (!M) err('kit.json: mask is missing');
  else {
    const whys = ['dust', 'clean', 'sick', 'chem', 'fire'];
    if (JSON.stringify((M.why || []).map((x) => x.id).sort()) !== JSON.stringify([...whys].sort())) err(`kit.json mask.why: must be exactly ${whys.join(', ')}`);
    for (const x of [...(M.why || []), ...(M.who || []), ...(M.what || [])]) { text(x.label, `kit.json mask option ${x.id}`); if (!x.icon) err(`kit.json mask option ${x.id}: no icon`); }
    for (const x of M.who || []) {
      if (!x.baby && !M.dust?.type?.[x.type]) err(`kit.json mask.who ${x.id}: type "${x.type}" has no line in mask.dust.type`);
      const ss = said(x.sources);
      for (const m of String(x.label.th).match(/\d+/g) || []) if (!new RegExp(`(^|[^0-9])${m}([^0-9]|$)`).test(ss)) err(`kit.json mask.who ${x.id}: ${m} is not in its sources`);
    }
    if (!(M.who || []).some((x) => x.baby)) err('kit.json mask.who: needs the under-2 answer (baby: true)');
    for (const [id, st] of Object.entries(M.status || {})) text(st, `kit.json mask.status ${id}`);
    const stIds = new Set(Object.keys(M.status || {}));
    for (const k of ['none', 'wear', 'stay', 'baby']) if (!stIds.has(k)) err(`kit.json mask.status: "${k}" is missing`);
    for (const [k, x] of Object.entries(M.dust?.type || {})) line(x, `kit.json mask.dust.type.${k}`);
    for (const k of ['next', 'doctor']) line(M.dust?.[k] || {}, `kit.json mask.dust.${k}`);
    (M.dust?.always || []).forEach((x, i) => line(x, `kit.json mask.dust.always[${i}]`));
    for (const w of M.what || []) {
      const job = M.clean?.[w.id];
      if (!job) { err(`kit.json mask.clean.${w.id} is missing`); continue; }
      if (!stIds.has(job.status)) err(`kit.json mask.clean.${w.id}: status "${job.status}" is unknown`);
      job.lines.forEach((x, i) => line(x, `kit.json mask.clean.${w.id}[${i}]`));
    }
    (M.clean?.always || []).forEach((x, i) => line(x, `kit.json mask.clean.always[${i}]`));
    for (const k of ['sick', 'chem', 'fire']) {
      const b = M[k];
      if (!b || !stIds.has(b.status)) { err(`kit.json mask.${k}: needs a known status`); continue; }
      if (b.guide && !GUIDE_IDS.includes(b.guide)) err(`kit.json mask.${k}: guide "${b.guide}" is not a guide`);
      b.lines.forEach((x, i) => line(x, `kit.json mask.${k}[${i}]`));
    }
    // Illness answers get the under-2 line without dust today's dust words.
    if (!M.baby) err('kit.json mask.baby: the under-2 line for answers that are not about dust is missing');
    else line(M.baby, 'kit.json mask.baby');
    for (const k of ['fit', 'change', 'buy', 'cant']) (M.card?.[k] || []).forEach((x, i) => line(x, `kit.json mask.card.${k}[${i}]`));
    // A house fire never sends anyone to look for a mask: no mask status, no card.
    if (['n95', 'surgical'].includes(M.fire?.status)) err('kit.json mask.fire: a house fire is "get out", never a mask');
  }
  // The agencies' own pages (kit.json → links): https, LINE accounts by their id,
  // deep links (not a home page that may open with a special page first), a
  // date checked, guides that exist, an English name for each agency.
  const LK = kitFile.links;
  const splash = new Set(['www.tmd.go.th', 'tmd.go.th', 'www.rid.go.th', 'rid.go.th', 'www.oic.or.th', 'oic.or.th', 'anamai.moph.go.th', 'www.antifakenewscenter.com', 'antifakenewscenter.com']);
  const seenL = new Set();
  for (const x of LK?.list || []) {
    const where = `kit.json links ${x.id}`;
    if (seenL.has(x.id)) err(`${where}: duplicate id`);
    seenL.add(x.id);
    text(x.label, where);
    if (!x.icon) err(`${where}: no icon`);
    let u = null;
    try { u = new URL(x.url); } catch { err(`${where}: bad url`); }
    if (u && u.protocol !== 'https:') err(`${where}: url must be https`);
    if (x.kind === 'line' && !/^https:\/\/line\.me\/R\/ti\/p\/@[a-z0-9_.-]+$/.test(x.url)) err(`${where}: a LINE account is https://line.me/R/ti/p/@id`);
    if (!['line', 'web'].includes(x.kind)) err(`${where}: kind must be line or web`);
    if (u && splash.has(u.hostname) && u.pathname === '/') err(`${where}: link a page deeper than ${u.hostname}'s home page`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(x.checked || '')) err(`${where}: checked must be YYYY-MM-DD`);
    else if ((Date.now() - Date.parse(`${x.checked}T00:00:00+07:00`)) / 864e5 > 120) warn(`${where}: checked ${x.checked}, over 120 days ago: run npm run links and update the dates`);
    for (const g of x.guides || []) if (!GUIDE_IDS.includes(g)) err(`${where}: guide "${g}" is not a guide`);
    if (!strings.seo?.en?.agencies?.[x.by] && !/^[\x20-\x7E]+$/.test(x.by || '')) err(`${where}: no English name for "${x.by}" in seo.en.agencies`);
  }
  if (!(LK?.list || []).length) err('kit.json: links is missing');
  for (const x of LK?.list || []) {
    if (x.note) line(x.note, `kit.json links ${x.id} note`);
    if (x.warn) line(x.warn, `kit.json links ${x.id} warn`);
  }
  // Turning on emergency alerts (DDPM's Cell Broadcast steps, v1.12.0).
  const AL = kitFile.alerts;
  if (!AL) err('kit.json: alerts is missing');
  else {
    text(AL.title, 'kit.json alerts.title');
    for (const k of ['intro', 'note']) line(AL[k] || {}, `kit.json alerts.${k}`);
    (AL.know || []).forEach((x, i) => line(x, `kit.json alerts.know[${i}]`));
    for (const os of ['ios', 'android']) {
      if (!(AL[os]?.steps || []).length) err(`kit.json alerts.${os}: needs steps`);
      (AL[os]?.steps || []).forEach((x, i) => text(x, `kit.json alerts.${os}[${i}]`));
    }
  }
  // v1.13.0: heat today, water, the tank, the emergency card, "I'm safe", the bag.
  const H = kitFile.hot;
  if (!H) err('kit.json: hot is missing');
  else {
    let prevHi = -1;
    for (const [i, l] of (H.levels || []).entries()) {
      const where = `kit.json hot level ${l.id}`;
      text(l.label, where);
      if (!/^#[0-9A-Fa-f]{6}$/.test(l.colour || '')) err(`${where}: colour must be #RRGGBB`);
      const lines = [...(l.all || []), ...(l.risk || [])];
      if (!(l.all || []).length) err(`${where}: needs lines for everyone`);
      lines.forEach((x, j) => line(x, `${where} line ${j}`));
      const ss = said([...new Set(lines.flatMap((x) => x.sources || []))]);
      for (const v of [l.lo, l.hi].filter((x) => x != null)) if (!new RegExp(`(^|[^0-9.])${String(v).replace('.', '\\.')}([^0-9]|$)`).test(ss)) err(`${where}: ${v} is not in the sources of its lines`);
      if (Number(l.lo) <= prevHi) err(`${where}: the bands must rise`);
      if ((i === H.levels.length - 1) !== (l.hi == null)) err(`${where}: only the top level is open (hi: null)`);
      prevHi = Number(l.hi ?? Infinity);
    }
    for (const k of ['risk', 'signs', 'sweat']) line(H[k] || {}, `kit.json hot.${k}`);
    (H.aid || []).forEach((x, i) => line(x, `kit.json hot.aid[${i}]`));
  }
  const W = kitFile.water;
  if (!W) err('kit.json: water is missing');
  else {
    for (const x of W.sizes || []) { text(x.label, `kit.json water size ${x.id}`); if (!(Number.isInteger(x.ml) && x.ml > 0)) err(`kit.json water size ${x.id}: ml must be a whole number`); }
    (W.lines || []).forEach((x, i) => line(x, `kit.json water.lines[${i}]`));
    if (!kitFile.items.find((x) => x.id === 'water')?.qty?.perPersonPerDay) err('kit.json water: the home check\'s water line has no perPersonPerDay to count from');
  }
  const T = kitFile.tank;
  if (!T) err('kit.json: tank is missing');
  else {
    for (const x of T.types || []) {
      const where = `kit.json tank type ${x.id}`;
      text(x.label, where);
      if (!(x.per1000 > 0)) err(`${where}: per1000 must be positive`);
      else if (!new RegExp(`(^|[^0-9])${x.per1000}([^0-9]|$)`).test(said(x.sources || []))) err(`${where}: ${x.per1000} is not in its sources' title or note`);
      if (x.dissolve) line(x.dissolve, `${where} dissolve`);
    }
    for (const k of ['steps', 'safety']) (T[k] || []).forEach((x, i) => line(x, `kit.json tank.${k}[${i}]`));
  }
  const I = kitFile.info;
  if (!I) err('kit.json: info is missing');
  else {
    for (const f of I.fields || []) { text(f.label, `kit.json info field ${f.id}`); text(f.placeholder, `kit.json info field ${f.id} placeholder`); if (!(f.max > 0 && f.max <= 80)) err(`kit.json info field ${f.id}: max must be 1–80`); }
    for (const k of ['why', 'keep', 'call']) (I[k] || []).forEach((x, i) => line(x, `kit.json info.${k}[${i}]`));
  }
  const SF = kitFile.safe;
  if (!SF) err('kit.json: safe is missing');
  else {
    for (const x of SF.status || []) {
      text(x.label, `kit.json safe status ${x.id}`);
      text(x.text, `kit.json safe status ${x.id} text`);
      if (x.at) text(x.at, `kit.json safe status ${x.id} at`);
      for (const n of x.calls || []) if (!helplines.helplines.some((h) => h.number === n)) err(`kit.json safe status ${x.id}: ${n} is not in helplines.json`);
    }
    if (!(SF.status || []).some((x) => x.calls?.length)) err('kit.json safe: "I need help" must show the numbers to call first');
    (SF.lines || []).forEach((x, i) => line(x, `kit.json safe.lines[${i}]`));
  }
  const BG = kitFile.bag;
  if (!BG) err('kit.json: bag is missing');
  else {
    for (const k of ['what', 'check']) line(BG[k] || {}, `kit.json bag.${k}`);
    const flagIds = new Set((kitFile.flags || []).map((f) => f.id));
    for (const [k, xs] of [['every', BG.every || []], ...Object.entries(BG.extra || {})]) {
      if (k !== 'every' && !flagIds.has(k)) err(`kit.json bag.extra.${k}: not a home-check answer`);
      for (const x of xs) {
        const where = `kit.json bag ${k} ${x.id}`;
        text(x.label, where);
        if (!['verified', 'partial'].includes(x.verify)) err(`${where}: verify must be verified or partial`);
        if (x.verify === 'partial' && !x.verifyNote) err(`${where}: a partial line needs a verifyNote`);
        if (!(x.sources || []).length) err(`${where}: needs sources`);
        for (const sid of x.sources || []) if (!sources[sid]) err(`${where}: unknown source "${sid}"`);
      }
    }
    if ([...(BG.every || []), ...Object.values(BG.extra || {}).flat()].some((x) => /เทียน|candle/i.test(`${x.label.th} ${x.label.en}`))) err('kit.json bag: no candles (torches, not candles)');
  }
  // v1.14.0: advice the sister app ภัยรอบบ้าน (Thai Risk) copies word for word,
  // by its own levels: flood (ติดตามไว้ · เตรียมตัว · เสี่ยงสูง) and UV (by the UV index).
  const FL = kitFile.flood;
  if (!FL) err('kit.json: flood is missing (ภัยรอบบ้าน reads its lines)');
  else {
    const want = ['watch', 'warn', 'danger'];
    if (JSON.stringify((FL.levels || []).map((l) => l.id)) !== JSON.stringify(want)) err(`kit.json flood.levels: must be ${want.join(', ')}, in that order (ภัยรอบบ้าน's levels above "nothing notable yet")`);
    for (const l of FL.levels || []) {
      const where = `kit.json flood level ${l.id}`;
      text(l.label, where);
      if (!(l.all || []).length) err(`${where}: needs at least one line`);
      (l.all || []).forEach((x, j) => line(x, `${where} line ${j}`));
    }
    if (!(FL.during || []).length) err('kit.json flood.during: needs lines (the /flood#during section)');
    (FL.during || []).forEach((x, i) => line(x, `kit.json flood.during[${i}]`));
    // v1.14.3 (ภัยรอบบ้าน's B28): the line for water off the hills, which ภัยรอบบ้าน shows at เตรียมตัว
    // when HII's flash-flood list set the level. It points to the guide that goes on (guide → its "during" phase).
    if (FL.flash) {
      text(FL.flash.label, 'kit.json flood.flash.label');
      line(FL.flash, 'kit.json flood.flash');
      const g = config.guides.find((x) => x.id === FL.flash.guide);
      if (!g || !config.hazards[g.hazard]?.slug) err(`kit.json flood.flash.guide: "${FL.flash.guide}" is not a guide with a page`);
      else if (!(checklists[g.id]?.items || []).some((x) => x.phase === 'during')) err(`kit.json flood.flash.guide: ${g.id} has no "during" part to link`);
    }
    // Every place in Thailand, whatever set the level: no river, canal or city named ("น้ำอาจมาถึง").
    for (const x of [...(FL.levels || []).flatMap((l) => l.all || []), ...(FL.during || []), ...(FL.flash ? [FL.flash] : [])]) {
      if (/แม่น้ำ|ลำคลอง|\briver\b|\bcanal\b|กรุงเทพ|Bangkok|หาดใหญ่|Hat Yai|เชียงใหม่|Chiang Mai/i.test(`${x.th} ${x.en}`)) err(`kit.json flood: "${x.th}" names a river, a canal or a city; a line must fit every place`);
    }
    for (const k of ['title', 'intro', 'levelsTitle']) text(FL[k], `kit.json flood.${k}`);
  }
  const UV = kitFile.uv;
  if (!UV) err('kit.json: uv is missing (ภัยรอบบ้าน reads its lines)');
  else {
    let prevHi = -1;
    for (const [i, l] of (UV.levels || []).entries()) {
      const where = `kit.json uv level ${l.id}`;
      text(l.label, where);
      if (!Number.isInteger(l.lo) || (l.hi != null && !Number.isInteger(l.hi))) err(`${where}: lo and hi are whole UV index numbers`);
      if (l.lo <= prevHi) err(`${where}: the bands must rise without a gap`);
      if (prevHi >= 0 && l.lo !== prevHi + 1) err(`${where}: starts at ${l.lo}, not right after ${prevHi}`);
      if ((i === UV.levels.length - 1) !== (l.hi == null)) err(`${where}: only the top level is open (hi: null)`);
      prevHi = l.hi ?? Infinity;
      if (!(l.all || []).length) err(`${where}: needs at least one line`);
      (l.all || []).forEach((x, j) => line(x, `${where} line ${j}`));
      const ss = said([...new Set((l.all || []).flatMap((x) => x.sources || []))]);
      for (const v of [l.lo, l.hi].filter((x) => x != null && x > 0)) if (!new RegExp(`(^|[^0-9])${v}([^0-9]|$)`).test(ss)) err(`${where}: ${v} is not in the sources of its lines`);
    }
    for (const k of ['title', 'intro', 'h1', 'desc']) text(UV[k], `kit.json uv.${k}`);
    (UV.notes || []).forEach((x, i) => line(x, `kit.json uv.notes[${i}]`));
    if (UV.link && (!/^https:\/\//.test(UV.link.url || '') || !UV.link.label?.th || !UV.link.label?.en)) err('kit.json uv.link: an https url and a label in both languages');
  }
}

// Stop here on content errors: the pages below assume the content is complete.
if (errors.length) finish();

// ---------------------------------------------------------------- site URL
const SITE = (process.env.SITE_URL
  || (!isPlaceholder(config.siteUrl) ? config.siteUrl : '')
  || process.env.CF_PAGES_URL
  || 'https://[DOMAIN]').replace(/\/$/, '');
if (SITE.includes('[DOMAIN]')) warn('No SITE_URL: link previews need an absolute address. Set SITE_URL in the Pages project or config.siteUrl.');

// ---------------------------------------------------------------- OG pages
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
const og = strings.og;
const ogEn = strings.ogEn;
if (!ogEn) err('strings.json: "ogEn" (English link previews) is missing');
for (const k of Object.keys(og)) if (k !== '_readme' && ogEn && !(k in ogEn)) err(`strings.json: ogEn.${k} is missing (every "og" key needs an English version)`);
// English pages live under /en/. x-default (people whose language is neither
// Thai nor English) goes to English.
const EN = '/en';
const alt = (thPath, enPath) => [['th', `${SITE}${thPath}`], ['en', `${SITE}${enPath}`], ['x-default', `${SITE}${enPath}`]];
// canonical: where search engines should index this page. The share pages
// (/c/*, /checklist/*) are copies of the app shell, so they point at "/".
// ld: optional JSON-LD object (index.html only).
const jsonLd = (o) => `<script type="application/ld+json">${JSON.stringify(o).replace(/</g, '\\u003c')}</script>`;
const ogBlock = ({ title, desc, image, alt: imgAlt, url, canonical = `${SITE}/`, ld, lang = 'th', alternates = [] }) => [
  '<!--OG:START-->',
  `<link rel="canonical" href="${canonical}">`,
  ...alternates.map(([hl, href]) => `<link rel="alternate" hreflang="${hl}" href="${href}">`),
  '<meta property="og:type" content="website">',
  `<meta property="og:site_name" content="${esc((lang === 'en' ? ogEn : og).siteName)}">`,
  `<meta property="og:title" content="${esc(title)}">`,
  `<meta property="og:description" content="${esc(desc)}">`,
  `<meta property="og:image" content="${SITE}${image}">`,
  '<meta property="og:image:type" content="image/png">',
  '<meta property="og:image:width" content="1200">',
  '<meta property="og:image:height" content="630">',
  `<meta property="og:image:alt" content="${esc(imgAlt)}">`,
  `<meta property="og:locale" content="${lang === 'en' ? 'en_US' : 'th_TH'}">`,
  `<meta property="og:locale:alternate" content="${lang === 'en' ? 'th_TH' : 'en_US'}">`,
  url ? `<meta property="og:url" content="${url}">` : '',
  '<meta name="twitter:card" content="summary_large_image">',
  `<meta name="twitter:image:alt" content="${esc(imgAlt)}">`,
  ld ? jsonLd(ld) : '',
  '<!--OG:END-->',
].filter(Boolean).join('\n');

const indexPath = path.join(PUB, 'index.html');
let indexHtml = fs.readFileSync(indexPath, 'utf8');
// The Thai meta description is generated from og.defaultDesc, like the title (rule 59).
indexHtml = indexHtml.replace(/<meta name="description" content="[^"]*">/, `<meta name="description" content="${esc(og.defaultDesc)}">`);
const OG_RE = /<!--OG:START-->[\s\S]*?<!--OG:END-->/;
if (!OG_RE.test(indexHtml)) err('index.html: OG markers <!--OG:START--> / <!--OG:END--> missing');

const page = (html, block, title) => html
  .replace(OG_RE, block)
  .replace(/<title>[^<]*<\/title>/, `<title>${esc(title)}</title>`)
  .replace(/<meta name="description" content="[^"]*">/, `<meta name="description" content="${esc(block.match(/og:description" content="([^"]*)"/)[1])}">`);

const fill = (s, vars) => s.replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? '');
const written = [];
const write = (rel, html) => {
  const file = path.join(PUB, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, html);
  written.push(rel);
};

// index.html keeps its own title; only its OG block is refreshed
const seo = strings.seo;
const seoUpdated = seo.updated;
// The pages say the date the way the app's cards do ("4 พ.ย. 69", "4 Nov 2026"); <time> keeps ISO (v1.15.2, #103).
const updatedOn = (lang) => `<time datetime="${seoUpdated}">${formatHouseDate(seoUpdated.replace(/-/g, ''), lang)}</time>`;
const gameDesc = indexHtml.match(/<meta name="description" content="([^"]*)">/)?.[1] || og.defaultDesc;
// Structured data: lets search engines and AI assistants recognise the game as
// one entity (Thai + English names, free, web-based, about floods).
// Who publishes the pages (the Article markup on the hazard pages names it as
// author and publisher; search engines asked for one, v1.9.2).
const PUBLISHER = { '@type': 'Organization', '@id': `${SITE}/#org`, name: og.siteName, alternateName: 'Baan Rod Mai?', url: `${SITE}/`, logo: `${SITE}/icons/icon-512.png` };
const indexLd = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'WebSite', '@id': `${SITE}/#website`, url: `${SITE}/`,
      name: og.siteName, alternateName: ['Baan Rod Mai?', 'บ้านรอดไหม'], inLanguage: 'th',
      publisher: { '@id': `${SITE}/#org` },
    },
    PUBLISHER,
    {
      '@type': ['VideoGame', 'WebApplication'], '@id': `${SITE}/#game`, url: `${SITE}/`,
      name: og.siteName, alternateName: 'Baan Rod Mai?', description: gameDesc,
      isPartOf: { '@id': `${SITE}/#website` },
      inLanguage: ['th', 'en'], image: `${SITE}/og/default.png`,
      genre: ['Educational game', 'Serious game'], gamePlatform: 'Web browser',
      // Tools first since v1.9.0: a utility with a game, not only a game.
      applicationCategory: 'UtilitiesApplication', operatingSystem: 'Any',
      playMode: 'SinglePlayer', timeRequired: 'PT1M', isAccessibleForFree: true,
      offers: { '@type': 'Offer', price: '0', priceCurrency: 'THB' },
      about: ['น้ำท่วม', 'Flood safety', 'ฝุ่น PM2.5', 'PM2.5 air pollution', 'ไฟไหม้', 'Home fire safety', 'ไฟดับ', 'Power cut preparedness', 'น้ำป่า ดินถล่ม', 'Flash floods and landslides', 'พายุ ฟ้าผ่า', 'Storms and lightning', 'แผ่นดินไหว', 'Earthquakes', 'อากาศร้อนจัด', 'Extreme heat'].map((name) => ({ '@type': 'Thing', name })),
      subjectOf: { '@type': 'WebPage', url: `${SITE}/learn` },
      dateModified: seoUpdated,
    },
  ],
};
// One version number: package.json. config.json must match it (the game reads
// it for the About sheet) and the start screen is stamped with it, so the
// version shows even before the script runs.
if (config.version !== pkgVersion) err(`config.json version "${config.version}" must equal package.json version "${pkgVersion}"`);
indexHtml = indexHtml.replace(/(<div class="app-version" id="app-version">)[^<]*(<\/div>)/, `$1v${pkgVersion}$2`);
// The owner's alert is written into the page, so the hub doesn't jump down when
// the script adds it on a slow connection (79 px at 2.75 s on slow 4G). The
// script still hides it after its end date and under a friend's challenge.
const ALERT_RE = /<div class="alert-card" id="alert-card"[^>]*>(?:<button[\s\S]*?<\/button>)?<\/div>/;
const alertHtml = (S) => {
  if (!(ALERT.guide && GUIDE_IDS.includes(ALERT.guide) && ALERT.until >= TODAY)) return '<div class="alert-card" id="alert-card" hidden></div>';
  const g = GUIDES.find((x) => x.id === ALERT.guide);
  // v1.11.0: it says until when ("ช่วงนี้ถึง 25 ต.ค.: …"), in the Bangkok calendar.
  const until = new Date(`${ALERT.until}T12:00:00+07:00`).toLocaleDateString(S === strings.en ? 'en-GB' : 'th-TH', { day: 'numeric', month: 'short', timeZone: 'Asia/Bangkok' });
  const text = fill(S.alertCard, { name: S[`guide${capM(ALERT.guide)}`], until });
  const lang = S === strings.en ? 'en' : 'th';
  const by = fill(ALERT.area ? S.alertByArea : S.alertBy, { by: ALERT.by?.[lang] || '', area: ALERT.area?.[lang] || '' });
  return `<div class="alert-card" id="alert-card"><button class="alert-btn" type="button" id="alert-open"><span aria-hidden="true">${esc(g.icon || '📢')}</span><span>${esc(text)}<small class="alert-by">${esc(by)}</small></span><span aria-hidden="true">›</span></button></div>`;
};
if (!ALERT_RE.test(indexHtml)) err('index.html: the #alert-card element is missing');
indexHtml = indexHtml.replace(ALERT_RE, alertHtml(strings.th));
// The start screen's static Thai text comes from strings.json, as the English
// page's does: text edited there can't go stale in index.html (rule 59).
indexHtml = indexHtml.replace(/(<([a-z0-9]+)\b[^>]*\bdata-i18n="(\w+)"[^>]*>)([^<]*)(<\/\2>)/g,
  (m, open, tag, key, text, close) => (typeof strings.th[key] === 'string' && !/\{\w+\}/.test(strings.th[key]) ? `${open}${esc(strings.th[key])}${close}` : m));
// ภัยรอบบ้าน's address comes from config.json → riskAppUrl (v1.14.0).
if (!/id="risk-link" href="[^"]*"/.test(indexHtml)) err('index.html: the #risk-link element (ภัยรอบบ้าน) is missing');
indexHtml = indexHtml.replace(/id="risk-link" href="[^"]*"/, `id="risk-link" href="${riskUrl('th')}"`);
// The Thai <title> is generated too, so it names every hazard the game covers.
indexHtml = indexHtml.replace(/<title>[^<]*<\/title>/, `<title>${esc(og.defaultTitle)}</title>`);
indexHtml = indexHtml.replace(OG_RE, ogBlock({
  title: og.defaultTitle, desc: og.defaultDesc, image: '/og/default.png', alt: og.defaultAlt, url: `${SITE}/`, ld: indexLd,
  alternates: alt('/', `${EN}/`),
}));
fs.writeFileSync(indexPath, indexHtml);

// English app shell for /en/: same game, but the HTML that crawlers and link
// previews see is English (lang, title, description, the start-screen text),
// so search engines can index it and shares from English players preview in
// English. The script switches the language from the /en path.
const enText = strings.en;
const localize = (html) => html
  .replace('<html lang="th">', '<html lang="en">')
  .replace('<body class="lang-th">', '<body class="lang-en">')
  .replace(/(<([a-z0-9]+)\b[^>]*\bdata-i18n="(\w+)"[^>]*>)([^<]*)(<\/\2>)/g,
    (m, open, tag, key, text, close) => (typeof enText[key] === 'string' ? `${open}${esc(enText[key])}${close}` : m))
  .replace(/(<[^>]*\bdata-i18n-aria="(\w+)"[^>]*>)/g,
    (tag, _, key) => (typeof enText[key] === 'string' ? tag.replace(/aria-label="[^"]*"/, `aria-label="${esc(enText[key])}"`) : tag))
  .replace(ALERT_RE, alertHtml(enText))
  .replace(/href="\/learn"/g, `href="${EN}/learn"`)
  .replace(`id="risk-link" href="${config.riskAppUrl}"`, `id="risk-link" href="${riskUrl('en')}"`)
  .replace('<link rel="manifest" href="/manifest.webmanifest">', `<link rel="manifest" href="${EN}/manifest.webmanifest">`)
  .replace(/(<button class="chip" id="btn-lang"[^>]*>)EN(<\/button>)/, '$1ไทย$2');
const enIndexLd = JSON.parse(JSON.stringify(indexLd));
enIndexLd['@graph'][0] = { ...enIndexLd['@graph'][0], '@id': `${SITE}${EN}/#website`, url: `${SITE}${EN}/`, name: ogEn.siteName, alternateName: ['Baan Rod Mai?', og.siteName], inLanguage: 'en' };
// By @id, not position: the publisher sits between the site and the game since v1.9.2.
const enGame = enIndexLd['@graph'].findIndex((n) => n['@id'] === `${SITE}/#game`);
enIndexLd['@graph'][enGame] = { ...enIndexLd['@graph'][enGame], url: `${SITE}${EN}/`, description: ogEn.defaultDesc, isPartOf: { '@id': `${SITE}${EN}/#website` }, subjectOf: { '@type': 'WebPage', url: `${SITE}${EN}/learn` } };
const enIndexHtml = page(localize(indexHtml), ogBlock({
  title: ogEn.defaultTitle, desc: ogEn.defaultDesc, image: '/og/en/default.png', alt: ogEn.defaultAlt,
  url: `${SITE}${EN}/`, canonical: `${SITE}${EN}/`, ld: enIndexLd, lang: 'en', alternates: alt('/', `${EN}/`),
}), ogEn.defaultTitle);
write('en/index.html', enIndexHtml);
// The English app installs as an English app (v1.13.0, visitor audit 4): its own
// manifest, from the Thai one, with English names, start page and shortcuts.
{
  const M = JSON.parse(fs.readFileSync(path.join(PUB, 'manifest.webmanifest'), 'utf8'));
  const name = (u) => { const id = new URL(u, SITE).searchParams.get('open'); return enText[`hub${capM(id)}`] || id; };
  const enM = {
    ...M, name: strings.seo.en.manifestName, short_name: strings.seo.en.manifestShort, description: ogEn.defaultDesc, lang: 'en', start_url: `${EN}/?source=pwa`,
    shortcuts: M.shortcuts.map((x) => ({ ...x, name: name(x.url), short_name: name(x.url), url: `${EN}${x.url}` })),
  };
  if (M.name !== strings.seo.th.manifestName) warn('manifest.webmanifest: its name differs from strings.json seo.th.manifestName');
  write('en/manifest.webmanifest', `${JSON.stringify(enM, null, 2)}\n`);
}

for (const { code: m, id: mode } of MODES) {
  const cap = capM(mode);
  for (let s = 0; s <= 10; s++) {
    const title = fill(og[`challengeTitle${cap}`], { score: s });
    // No og:url here: the shared link must keep its ?h= house key.
    write(`c/${m}${s}.html`, page(indexHtml, ogBlock({
      title, desc: og[`challengeDesc${cap}`], image: `/og/${m}${s}.png`, alt: title,
    }), `${title} · บ้านรอดไหม?`));
  }

  for (let s = 0; s <= 10; s++) {
    const title = fill(ogEn[`challengeTitle${cap}`], { score: s });
    write(`en/c/${m}${s}.html`, page(enIndexHtml, ogBlock({
      title, desc: ogEn[`challengeDesc${cap}`], image: `/og/en/${m}${s}.png`, alt: title,
      canonical: `${SITE}${EN}/`, lang: 'en',
    }), `${title} · Baan Rod Mai?`));
  }
}
// One shareable "what to do" page per guide (/checklist/<id>), game or not:
// the app opens on that guide, and the link preview is its picture. Search
// engines are pointed at the hazard's own page, which has the same list as
// text (the canonical used to be the start screen, so neither was indexed).
for (const id of GUIDE_IDS) {
  const cap = capM(id);
  const slug = config.hazards[GUIDES.find((g) => g.id === id).hazard]?.slug;
  const ct = og[`checklistTitle${cap}`];
  write(`checklist/${id}.html`, page(indexHtml, ogBlock({
    title: ct, desc: og.checklistDesc, image: `/og/checklist-${id}.png`, alt: ct, url: `${SITE}/checklist/${id}`,
    canonical: slug ? `${SITE}/${slug}` : `${SITE}/`,
  }), `${ct} · บ้านรอดไหม?`));
  const cte = ogEn[`checklistTitle${cap}`];
  write(`en/checklist/${id}.html`, page(enIndexHtml, ogBlock({
    title: cte, desc: ogEn.checklistDesc, image: `/og/en/checklist-${id}.png`, alt: cte, url: `${SITE}${EN}/checklist/${id}`,
    canonical: slug ? `${SITE}${EN}/${slug}` : `${SITE}${EN}/`, lang: 'en',
  }), `${cte} · Baan Rod Mai?`));
}

// ---------------------------------------------------------------- SEO / AI search
// The game renders with JavaScript, which most AI crawlers (and link previews)
// never run. /learn is a plain, script-free page with every lesson, its reason
// and its sources, generated from the same JSON the game uses, so search
// engines and AI assistants can read and cite exactly what the game teaches.
if (!seo?.th || !seo?.en || !/^\d{4}-\d{2}-\d{2}$/.test(seo?.updated || '')) err('strings.json: "seo" block (th, en, updated YYYY-MM-DD) is missing or incomplete');
const S = seo.th, E = seo.en;
const seoFiles = [];
const writeSeo = (rel, body) => { fs.writeFileSync(path.join(PUB, rel), body); seoFiles.push(rel); };
const T = (o) => esc(o?.th ?? '');
// Thai pages are Thai only since v1.11.0: the English twin under every line made /flood
// about 50 screens long on a phone, and /en/ pages (hreflang) serve English readers.
const En = () => '';
const L2 = (o, lang) => (lang === 'en' ? o?.en : o?.th) ?? '';
const LEARN_URL = `${SITE}/learn`;
const roomOrder = roomsFile.rooms.map((r) => r.id);
const lessons = (mode) => itemsFile.items
  .filter((it) => it.mode === mode && it.enabled !== false)
  .sort((a, b) => roomOrder.indexOf(a.room) - roomOrder.indexOf(b.room));
// Every source line on the pages (lessons, guides, tools, the shared flood and UV lines) since v1.15.0: an agency's
// name once, then a link per source (srcGroups below). Before, a lesson read "กรมควบคุมโรค (2024) · กรมควบคุมโรค (2025)
// · กรมควบคุมโรค (2024)" (visitor audit 3, B23; 11 of 44 lessons on /flood).
const srcLinks = (ids, lang = 'th') => srcGroups((ids || []).filter((id) => sources[id]), lang);
// v1.14.0: the family's shared lines (kit.json → flood, uv), each with its sources.
// Grouped by agency, each year its own link ("ปภ.: 2026, 2024"), so a line with three
// DDPM reports doesn't read the agency's full name three times (visitor walk, v1.14.0).
// Each link's label is the source's year; when one agency has two sources in the same year, its month
// too ("ต.ค. 2026", "Oct 2026"), and the day if that still repeats. "2026, 2026, 2026" told a visitor
// nothing (arrival audit, v1.14.1).
const SRC_MONTHS = {
  th: ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'],
  en: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
};
const srcDates = (ids, lang) => {
  const d = ids.map((id) => sources[id].date || '');
  // A source with no date shows its site's name instead of a dot (v1.14.3: "·" read as a broken link).
  const site = (i) => { try { return new URL(sources[ids[i]].url).hostname.replace(/^www\./, ''); } catch { return '·'; } };
  const fmt = (x, depth) => {
    if (!x) return '·';
    const [y, m, day] = x.split('-');
    if (depth === 0 || !m) return y;
    const mon = SRC_MONTHS[lang][+m - 1];
    return depth === 1 || !day ? `${mon} ${y}` : `${+day} ${mon} ${y}`;
  };
  return d.map((x, i) => {
    if (!x) return site(i);
    let depth = 0;
    while (depth < 2 && d.some((o, j) => j !== i && o && fmt(o, depth) === fmt(x, depth))) depth++;
    return fmt(x, depth);
  });
};
// An agency's own document and a news report quoting it are told apart ("ปภ.: … · ปภ. (ข่าว): …"):
// news reports point to the agency's words, they aren't its words (FloodWatch's review, v1.14.2).
const srcGroups = (ids, lang) => {
  const X = lang === 'en' ? E : S;
  const groups = new Map();
  for (const id of new Set(ids)) {
    if (!sources[id]) continue;
    const key = `${sources[id].agency}\u0000${sources[id].kind === 'secondary' ? 'news' : ''}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(id);
  }
  return [...groups].map(([key, gIds]) => {
    const [ag, news] = key.split('\u0000');
    const name = `${lang === 'en' ? (seo.en.agencies?.[ag] || ag) : ag}${news ? X.srcNews : ''}`;
    // Each link keeps its comma: the links are 44 px inline blocks, and a break may fall on
    // either side of one, so ", 2022" could start a line (the owner's 320 px view, v1.15.2).
    const links = srcDates(gIds, lang).map((label, i) => `<a href="${esc(sources[gIds[i]].url)}">${esc(label)}</a>`);
    return `${esc(name)}: ${links.map((a, i) => (i < links.length - 1 ? `<span class="nw">${a},</span>` : a)).join(' ')}`;
  }).join(' · ');
};
const kitSrcSpan = (xs, lang) => {
  const X = lang === 'en' ? E : S;
  const partial = xs.some((x) => x.verify !== 'verified');
  return `<span class="src">${esc(X.sources)}: ${srcGroups(xs.flatMap((x) => x.sources || []), lang)}${partial ? ` <span class="flag"><span class="nw">· ⚠️</span> ${esc(X.partialNote)}</span>` : ''}</span>`;
};
const kitText = (x, lang) => `${esc(L2(x, lang))}${x.verify !== 'verified' ? ' ⚠️' : ''}`;
// A level's lines, one bullet each: run together with <br>, the English lines read as one paragraph
// (arrival audit, v1.14.1).
const kitLines = (xs, lang) => `<ul class="ln">${xs.map((x) => `<li>${kitText(x, lang)}</li>`).join('')}</ul>`;
// /flood#during: while the water is rising, and what to do first at each of ภัยรอบบ้าน's levels.
// data-guide: ภัยรอบบ้าน links straight to this part, so reading it counts as opening the flood guide (v1.24.0).
const floodDuring = (lang) => {
  const F = kitFile.flood;
  if (!F) return '';
  return `<h2 id="during">${esc(L2(F.title, lang))}</h2>
<p>${esc(L2(F.intro, lang))}</p>
<ol class="steps" role="list" data-guide="prepare">
${F.during.map((x) => `<li>${kitText(x, lang)}<br>${kitSrcSpan([x], lang)}</li>`).join('\n')}
</ol>
<h3 id="levels">${esc(L2(F.levelsTitle, lang))}</h3>
<ul>
${F.levels.map((l) => `<li id="level-${l.id}"><b>${esc(L2(l.label, lang))}</b>${kitLines(l.all, lang)}${kitSrcSpan(l.all, lang)}</li>`).join('\n')}
</ul>${floodFlash(lang)}`;
};
// /flood#flash (v1.14.3): water off the hills comes fast; its line, then the guide that goes on.
const floodFlash = (lang) => {
  const X = kitFile.flood?.flash;
  if (!X) return '';
  const g = config.guides.find((x) => x.id === X.guide);
  const href = `${lang === 'en' ? EN : ''}/${config.hazards[g.hazard].slug}#${g.id}-during`;
  return `
<h3 id="flash">${esc(L2(X.label, lang))}</h3>
<ul>
<li>${kitText(X, lang)}<br>${kitSrcSpan([X], lang)}</li>
</ul>
<p class="check"><a href="${href}">📋 ${esc(L2(checklists[g.id].title, lang))}</a></p>`;
};
const lessonHtml = (it) => {
  const right = it.choices.find((c) => c.correct);
  const wet = it.wet ? it.wet.choices.find((c) => c.correct) : null;
  return `<article id="${esc(it.id)}">
<h3>${T(it.name)} ${En(it.name)}</h3>
<p class="room">${T(roomById.get(it.room)?.name)} · ${esc(strings.th[`topic_${it.topic}`] || '')}</p>
<p><b>${esc(S.doThis)}:</b> ${T(right.label)} ${En(right.label)}</p>
<p class="tip">${T(it.tip)} ${En(it.tip)}</p>
${it.why ? `<p><b>${esc(S.why)}:</b> ${T(it.why)}</p>` : ''}
${wet ? `<p><b>${esc(S.ifWet)}:</b> ${T(wet.label)} ${En(wet.label)}${it.wet.tip ? ` · ${T(it.wet.tip)}` : ''}</p>` : ''}
<p class="src">${esc(S.sources)}: ${srcLinks([...(it.sources || []), ...(it.wet?.sources || [])])}${it.verify === 'partial' ? ` <span class="flag"><span class="nw">· ⚠️</span> ${esc(S.partialNote)}</span>` : ''}</p>
</article>`;
};
const lessonsBy = Object.fromEntries(MODE_IDS.map((id) => [id, lessons(id)]));
const allLessons = MODE_IDS.flatMap((id) => lessonsBy[id]);
// An index by topic, so a link such as /learn#t-health can be shared when a
// topic is in the news. Each entry jumps to the lesson's article.
const topicIndex = (lang) => `<h2 id="topics">${esc((lang === 'en' ? E : S).topicsTitle)}</h2>
${(config.topics || []).map((tp) => {
  const its = allLessons.filter((it) => it.topic === tp);
  return `<div class="tix" id="t-${tp}"><p><b>${esc(strings[lang][`topic_${tp}`])}</b> (${its.length})</p><ul>${its.map((it) => `<li><a href="#${esc(it.id)}">${esc(it.name[lang])}</a></li>`).join('')}</ul></div>`;
}).join('\n')}`;
const nLessons = allLessons.length;
const learnTitle = fill(S.learnTitle, { n: nLessons });
const usedSources = [...new Set(itemsFile.items.flatMap((it) => [...(it.sources || []), ...(it.wet?.sources || [])]))].filter((id) => sources[id]);
const learnLd = {
  '@context': 'https://schema.org',
  '@type': 'Article',
  '@id': `${LEARN_URL}#article`, url: LEARN_URL, mainEntityOfPage: LEARN_URL,
  headline: S.learnH1, name: learnTitle, description: S.learnDesc,
  inLanguage: 'th', dateModified: seoUpdated, image: `${SITE}/og/default.png`,
  isPartOf: { '@id': `${SITE}/#website` }, about: { '@id': `${SITE}/#game` },
  isAccessibleForFree: true,
  author: PUBLISHER, publisher: PUBLISHER,
  citation: usedSources.map((id) => sources[id].url),
};
// The app's own Kanit, from app.css (one source): the pages a reader reaches from search, a QR code or
// ภัยรอบบ้าน look like the app, and their layout no longer depends on the phone's (or the test
// machine's) Thai font (v1.18.3). The same four files the app ships and caches.
const FONT_FACES = (fs.readFileSync(path.join(PUB, 'css/app.css'), 'utf8').match(/@font-face \{[^}]*\}/g) || []);
if (FONT_FACES.length !== 4) err(`app.css: expected 4 Kanit @font-face rules for the pages, found ${FONT_FACES.length}`);
// One template for every plain page (/learn, the hazard pages, both languages).
const SEO_CSS = `${FONT_FACES.join('\n')}
body{margin:0;background:#FFF4E3;color:#2b2118;font:1.0625rem/1.65 Kanit,"Noto Sans Thai",Tahoma,sans-serif}
main{max-width:720px;margin:0 auto;padding:0 16px 48px}main>:first-child:not(.pg){margin-top:20px}
.nw{white-space:nowrap}p,li,h1,h2,h3{text-wrap:pretty}
h1{font-size:1.6em;line-height:1.3;margin:.3em 0}h2{margin-top:2em;border-bottom:3px solid #f2c48d}
h3{margin:0 0 .2em;font-size:1.1em}article{background:#fff;border-radius:14px;padding:14px 16px;margin:14px 0}
article p{margin:.35em 0}.en{display:block;color:#6b5a4a;font-size:.86em}h3 .en{display:inline;margin-left:.3em}
.room{color:#8a6d4f;font-size:.85em;margin:0}.tip{background:#fff4e3;border-radius:10px;padding:6px 10px}
.src{font-size:.85em;color:#6b5a4a}.flag{white-space:normal}a{color:#9a4a00}.dot{display:inline-block;width:.9em;height:.9em;border-radius:50%;border:1px solid #3a2a1f;vertical-align:-.1em}
.cta{display:inline-block;background:#FFC83D;color:#3E2A1E;box-shadow:0 4px 0 rgba(62,42,30,.22);font-weight:600;text-decoration:none;border-radius:999px;padding:12px 24px;min-height:44px;box-sizing:border-box}
.src a,.help a{display:inline-block;min-height:44px;line-height:44px}
.src a,.help a{min-width:44px;max-width:100%;overflow-wrap:anywhere;text-align:center}
.tix{background:#fff;border-radius:14px;padding:8px 14px;margin:10px 0}.tix p{margin:.2em 0}.tix ul{list-style:none;margin:0;padding:0;display:flex;flex-wrap:wrap;gap:6px}
.tix li{margin:0}.tix a{display:inline-block;min-height:44px;padding:9px 12px;line-height:1.4;border:2px solid #f2c48d;border-radius:999px;text-decoration:none;font-size:.92em;box-sizing:border-box}li{margin:.3em 0}footer{margin-top:2em;font-size:.9em;color:#6b5a4a}
.top a,.check a,a.tool-a{display:inline-block;min-height:44px;padding:10px 0;line-height:1.5;box-sizing:border-box}.play{display:flex;flex-wrap:wrap;gap:10px}.tix a[aria-current]{background:#f2c48d;color:#3E2A1E}
.jump{display:flex;flex-wrap:wrap;gap:6px;margin:8px 0}.jump a{display:inline-block;min-height:44px;padding:9px 14px;line-height:1.4;border:2px solid #f2c48d;border-radius:999px;background:#fff;text-decoration:none;font-size:.92em;box-sizing:border-box}
.tel{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin:6px 0}.tel a{display:inline-grid;place-items:center;min-width:64px;min-height:44px;padding:2px 10px;border-radius:18px;background:#FDE3DA;color:#8A2E12;font-weight:600;text-decoration:none;box-sizing:border-box;line-height:1.2;text-align:center}.tel small{display:block;max-width:11em;font-size:.72em;font-weight:500;line-height:1.2}
.pg{position:relative;margin:0 -16px 14px;padding:12px 16px 16px;border-radius:0 0 26px 26px;background:linear-gradient(#A9DCF5,#E3F5FC 62%,#BFE0A6 62.5%,#8CC45E);background:radial-gradient(130% 60px at 30% 100%,#8CC45E 98%,transparent),radial-gradient(110% 64px at 88% 100%,#BFE0A6 98%,transparent),linear-gradient(#A9DCF5,#E3F5FC)}
.pg h1{margin:.2em 0 1.1em;padding-right:104px}.pg a{color:#7a3a00}.pg-gk{position:absolute;right:14px;bottom:8px;width:92px;height:100px}.pg-gk svg{display:block;width:100%;height:100%}
.steps{counter-reset:c;margin:.6em 0;padding:0;list-style:none}.steps>li{position:relative;margin:8px 0;padding:9px 12px 9px 52px;border-radius:14px;background:#fff;box-shadow:0 2px 0 #EBD8BF;counter-increment:c}.steps>li::before{content:counter(c);position:absolute;left:10px;top:8px;width:30px;height:30px;border-radius:50%;background:#FFC83D;color:#3E2A1E;font-weight:600;line-height:30px;text-align:center}
.check{margin:8px 0}.check>a:only-child{display:block;min-height:50px;padding:11px 14px;border:2px solid #EBD8BF;border-radius:14px;background:#fff;box-shadow:0 3px 0 #EBD8BF;color:#3E2A1E;font-weight:600;text-decoration:none}
h2,h3,li{scroll-margin-top:8px}.ln{margin:.1em 0 .2em;padding-left:1.2em}.ln li{margin:.1em 0}li:target{list-style:none;background:#fff;border-radius:10px;box-shadow:0 0 0 6px #fff,0 0 0 9px #f2c48d}.top{font-size:.9em;margin:0}
h2 .en{display:inline;margin-left:.4em;font-size:.7em}
@media (max-width:380px){.tel .lbl{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}h1{font-size:1.3em;line-height:1.25;margin:.2em 0}h2{font-size:1.2em;margin-top:.9em}.tel a{min-width:56px}.jump,.tel{margin:4px 0}.top{font-size:.85em}.pg{margin-bottom:6px;padding:2px 16px 14px;border-radius:0 0 18px 18px;background:radial-gradient(130% 24px at 30% 100%,#8CC45E 98%,transparent),radial-gradient(110% 28px at 88% 100%,#BFE0A6 98%,transparent),linear-gradient(#A9DCF5,#E3F5FC)}.pg h1{margin:0 0 .55em;padding-right:0}.pg-gk{display:none}.steps>li{margin:6px 0;padding:7px 10px 7px 46px}.steps>li::before{left:8px;top:6px}}`;
// Thai words in config.json → keepTogether never break across lines (the
// same <span class="nw"> the app adds, util.js → keepWordsIn): text only,
// never inside a tag or an attribute.
const KEEP_RE = (config.keepTogether || []).length ? new RegExp([...config.keepTogether].sort((a, b) => b.length - a.length).join('|'), 'g') : null;
const keepHtml = (html) => (KEEP_RE ? html.split(/(<[^>]*>)/).map((part, i) => (i % 2 ? part : part.replace(KEEP_RE, '<span class="nw">$&</span>'))).join('') : html);
// The top of every plain page (v1.23.0): the way home and the H1 on the start screen's sky, with น้องจก
// dressed for the hazard. On a small phone น้องจก steps aside, so the first line stays on the first screen.
const pageHead = (main, prop = 'none') => main.replace(/^<main>\n(<p class="top">[\s\S]*?<\/p>\n<h1[^>]*>[\s\S]*?<\/h1>)/,
  (m, top) => `<main>\n<header class="pg">\n<div class="pg-gk">${geckoSVG({ prop })}</div>\n${top}\n</header>`);
const propOfHazard = (h) => MODES.find((m) => m.id === h.modes[0])?.prop || GUIDES.find((g) => g.id === h.guides[0])?.prop || 'none';
const seoPage = ({ lang, title, desc, url, thPath, enPath, image, ld, main, prop }) => `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="theme-color" content="#FFF4E3">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${url}">
${alt(thPath, enPath).map(([hl, href]) => `<link rel="alternate" hreflang="${hl}" href="${href}">`).join('\n')}
<meta property="og:type" content="article">
<meta property="og:site_name" content="${esc((lang === 'en' ? ogEn : og).siteName)}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:image" content="${SITE}${image}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="${esc(title)}">
<meta property="og:locale" content="${lang === 'en' ? 'en_US' : 'th_TH'}">
<meta property="og:locale:alternate" content="${lang === 'en' ? 'th_TH' : 'en_US'}">
<meta property="og:url" content="${url}">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="/icons/icon.svg" type="image/svg+xml">
<link rel="preload" href="/fonts/kanit-thai-400.woff2" as="font" type="font/woff2" crossorigin>
${ld ? jsonLd(ld) : ''}
<style>
${SEO_CSS}
</style>
</head>
<body>
${lang === 'th' ? keepHtml(pageHead(main, prop)) : pageHead(main, prop)}
</body>
</html>
`;
// English pages must not show Thai outside Thai-tagged spans (link addresses
// and the JSON-LD excepted).
const thaiLeak = (html) => /[฀-๿]/.test(html.replace(/lang="th"[^>]*>[^<]*</g, '').replace(/<script[\s\S]*?<\/script>/g, '').replace(/href="[^"]*"/g, ''));

// Shared blocks: lessons by mode, the modes' checklists and the helplines.
const sectionsTh = (ids) => ids.map((id) => `<h2 id="${id}">${esc(S[`section${capM(id)}`])}</h2>
${lessonsBy[id].map(lessonHtml).join('\n')}`).join('\n');
// A checklist, grouped by phase (before, during, after) when it has them. The
// guides with no game carry a source on every line, shown under the line.
const phaseGroups = (list) => {
  const ph = ['before', 'during', 'after'].filter((p) => list.items.some((x) => x.phase === p));
  return ph.length ? ph.map((p) => ({ p, items: list.items.filter((x) => x.phase === p) })) : [{ p: null, items: list.items }];
};
// A guide can name its phases (heat: "if someone is ill from the heat", not "after").
const phaseName = (list, p, lang) => list.phaseNames?.[p]?.[lang] || strings[lang][`phase${capM(p)}`];
const clSrc = (c, lang) => (c.sources?.length ? `<br><span class="src">${esc((lang === 'en' ? E : S).sources)}: ${srcLinks(c.sources, lang)}${c.verify === 'partial' ? ` <span class="flag"><span class="nw">· ⚠️</span> ${esc((lang === 'en' ? E : S).partialNote)}</span>` : ''}</span>` : '');
// title = false (a hazard page that is its guide): the H1 says it, so the phases are the headings.
const checklistsTh = (ids, level = 3, title = true) => ids.filter((m) => checklists[m]).map((m) => {
  let n = 0;
  const hp = title ? level + 1 : level;
  return `${title ? `<h${level} id="cl-${m}">${T(checklists[m].title)} ${En(checklists[m].title)}</h${level}>\n` : ''}${phaseGroups(checklists[m]).map((g) => `${g.p ? `<h${hp} id="${m}-${g.p}">${esc(phaseName(checklists[m], g.p, 'th'))}</h${hp}>\n` : ''}<ol class="steps" role="list" data-guide="${m}" start="${n + 1}" style="counter-reset:c ${n}">${g.items.map((c) => (n++, `<li>${esc(c.th)}${clSrc(c, 'th')}</li>`)).join('')}</ol>`).join('\n')}`;
}).join('\n');
const helplineHtml = `<ul class="help">${helplines.helplines.map((h) => `<li><a href="tel:${h.number}"><b>${h.number}</b></a> ${T(h.who)}: ${T(h.what)}</li>`).join('')}</ul>`;

// Hazard pages (/flood, /pm25, /fire and /en/…): one page per hazard with only
// its lessons, so a search such as "ป้องกันฝุ่น PM2.5 ในบ้าน" lands on the answer,
// next to a button that opens that mode (/?mode=dust). Slugs: config.json → hazards.
const hazardList = Object.entries(HAZARDS)
  .map(([id, v]) => ({ id, slug: v.slug, tools: v.tools || [], modes: MODES.filter((m) => m.hazard === id).map((m) => m.id), guides: GUIDES.filter((g) => g.hazard === id).map((g) => g.id) }))
  .filter((h) => h.modes.length || h.guides.length);
const hazardChips = (lang, current) => `<div class="tix" id="hazards"><p><b>${esc((lang === 'en' ? E : S).byHazard)}</b></p><ul>${hazardList.map((h) => `<li><a href="${lang === 'en' ? EN : ''}/${h.slug}"${h.id === current ? ' aria-current="page"' : ''}>${esc((lang === 'en' ? E : S)[`hazard${capM(h.id)}Nav`])}</a></li>`).join('')}</ul></div>`;
const playLinks = (lang, ids) => !ids.length ? '' : `<p class="play">${ids.map((id) => `<a class="cta" href="${lang === 'en' ? EN : ''}/?mode=${id}">${esc(fill((lang === 'en' ? E : S).playMode, { mode: strings[lang][`mode${capM(id)}`], s: config.round[id].seconds }))}</a>`).join(' ')}</p>`;
// Every tool any hazard offers (/?open=kit, /?open=plan), for /learn and llms.txt.
const allTools = { tools: [...new Set(hazardList.flatMap((h) => h.tools))] };
// The agencies' own pages for the hazard's guides (kit.json → links, v1.12.0).
const agencyLinks = (lang, h) => {
  const xs = (kitFile.links?.list || []).filter((x) => x.guides.some((g) => h.guides.includes(g)));
  if (!xs.length) return '';
  const X = lang === 'en' ? E : S;
  return `<p class="check"><b>${esc(X.toolsPageLinks)}:</b> ${xs.map((x) => `<a href="${esc(x.url)}" rel="noopener">${esc(x.icon)} ${esc(L2(x.label, lang))}</a>`).join(' · ')}</p>`;
};
const toolLinks = (lang, h) => h.tools.map((tool) => `<p class="check"><a href="${lang === 'en' ? EN : ''}/?open=${tool}">${esc((lang === 'en' ? E : S)[`tool${capM(tool)}`])}</a></p>`).join('\n');
// ภัยรอบบ้าน (v1.14.0): what is happening now at the reader's subdistrict, in
// the page's language; FloodWatch and Air4Thai follow as extra links.
// v1.24.0: a guide read here counts on the start screen's home too, so the way on leads there.
const homeLine = (lang) => `<p class="check"><a href="${lang === 'en' ? EN : ''}/">🏡 ${esc((lang === 'en' ? E : S).homeNext)}</a></p>`;
// Most readers from ภัยรอบบ้าน land on these pages, not in the app: when a guide's lines come on screen, note its id on
// this device, as opening it in the app does (main.js → GUIDES_READ_KEY). Nothing is sent, and a browser that
// can't do it just shows the page.
const GUIDE_READ_JS = `<script>
try {
  const key = 'brm:guides-read';
  const seen = new IntersectionObserver((all) => {
    for (const x of all.filter((e) => e.isIntersecting)) {
      seen.unobserve(x.target);
      try {
        const had = JSON.parse(localStorage.getItem(key) || '[]');
        localStorage.setItem(key, JSON.stringify([...new Set([...(Array.isArray(had) ? had : []), x.target.dataset.guide])]));
      } catch { /* storage is off */ }
    }
  });
  for (const el of document.querySelectorAll('[data-guide]')) seen.observe(el);
} catch { /* an old browser */ }
</script>`;
const riskLine = (lang) => `<p class="check"><a href="${esc(riskUrl(lang))}" rel="noopener">📍 ${esc(strings[lang].riskLinkGuide)}</a></p>`;
// "Check before you go" (FloodWatch, Air4Thai), once per address.
const checkLinks = (lang, ids) => {
  const seen = new Set();
  const str = (base, id) => strings[lang][`${base}${capM(id)}`] ?? strings[lang][base];
  return ids.map((id) => [id, modeLink(config, id)])
    .filter(([, u]) => u && !isPlaceholder(u) && !seen.has(u) && seen.add(u))
    .map(([id, u]) => `<p class="check"><a href="${esc(u)}">${esc(str('forecastIcon', id))} ${esc(str('forecastLong', id))}</a></p>`).join('\n');
};

// The top of a hazard page, for someone reading it while it happens: a jump to
// each list (or each phase of a guide) and the three main helplines.
// v1.11.0: the guide's own numbers (config.json → guides[].calls), each with its short name.
const callsOf = (gid) => {
  const nums = GUIDES.find((g) => g.id === gid)?.calls || helplines.helplines.filter((x) => x.main).slice(0, 3).map((x) => x.number);
  return nums.map((n) => helplines.helplines.find((x) => x.number === n)).filter(Boolean);
};
const telRow = (lang, gid) => `<p class="tel"><span>☎️ <span class="lbl">${esc(strings[lang].telFree)}</span></span>${callsOf(gid).map((x) => `<a href="tel:${x.number}"><b>${x.number}</b>${x.short ? `<small>${esc(L2(x.short, lang))}</small>` : ''}</a>`).join('')}</p>`;
const jumpRow = (lang, h, lists) => {
  const guideOnly = !h.modes.length;
  // /flood (v1.14.1): the part for while the water is rising sits between the two checklists, in time order,
  // with short labels so the three fit one row at 320 px in English (and two rows in Thai, the list still on screen)
  const flood = h.id === 'flood' && kitFile.flood && lists.length === 2;
  const links = flood
    ? [[`cl-${lists[0]}`, strings[lang].floodJumpBefore], ['during', strings[lang].floodJumpDuring], [`cl-${lists[1]}`, strings[lang].floodJumpAfter]]
    : guideOnly
    ? lists.flatMap((g) => phaseGroups(checklists[g]).filter((x) => x.p).map((x) => [`${g}-${x.p}`, phaseName(checklists[g], x.p, lang)]))
    : lists.length > 1 ? lists.map((g) => [`cl-${g}`, strings[lang][`mode${capM(g)}`] || L2(checklists[g].title, lang)]) : [];
  if (!links.length) return '';
  return `<nav class="jump" aria-label="${esc(strings[lang].guideJump)}">${links.map(([id, label]) => `<a href="#${id}">${esc(label)}</a>`).join('')}</nav>`;
};

writeSeo('learn.html', seoPage({
  lang: 'th', title: learnTitle, desc: S.learnDesc, url: LEARN_URL, thPath: '/learn', enPath: `${EN}/learn`,
  image: '/og/default.png', ld: learnLd,
  main: `<main>
<p class="top"><a href="/">${esc(og.siteName)}</a><span class="nw"> · <a href="${EN}/learn" lang="en" hreflang="en">English</a></span></p>
<h1>${esc(S.learnH1)}</h1>
<p>${esc(S.learnIntro)}</p>
<p class="en" lang="en">${esc(E.learnIntro)}</p>
<p><a class="cta" href="/">${esc(S.playCta)}</a></p>
<p class="src">${esc(S.updated)}: ${updatedOn('th')}</p>
${hazardChips('th')}
${topicIndex('th')}
${sectionsTh(MODE_IDS)}
<h2 id="checklists">${esc(S.checklists)}</h2>
${checklistsTh(GUIDE_IDS)}
${toolLinks('th', allTools)}
<h2 id="helplines">${esc(S.helplines)}</h2>
${helplineHtml}
<p><a class="cta" href="/">${esc(S.back)}</a></p>
<footer><p>${esc(strings.th.disclaimer)}</p></footer>
</main>`,
}));

// /en/learn: the same lessons, English first, for international search and
// AI assistants. It says plainly that the advice and hotlines are Thai.
const LEARN_EN = `${SITE}${EN}/learn`;
for (const ag of new Set(Object.values(sources).map((x) => x.agency))) if (!seo.en.agencies?.[ag]) err(`strings.json: seo.en.agencies has no English name for "${ag}"`);
const enLesson = (it) => {
  const right = it.choices.find((c) => c.correct);
  const wet = it.wet ? it.wet.choices.find((c) => c.correct) : null;
  return `<article id="${esc(it.id)}">
<h3>${esc(it.name.en)} <span class="en" lang="th">${esc(it.name.th)}</span></h3>
<p class="room">${esc(roomById.get(it.room)?.name?.en || '')} · ${esc(strings.en[`topic_${it.topic}`] || '')}</p>
<p><b>${esc(E.doThis)}:</b> ${esc(right.label.en)}</p>
<p class="tip">${esc(it.tip.en)}</p>
${it.why?.en ? `<p><b>${esc(E.why)}:</b> ${esc(it.why.en)}</p>` : ''}
${wet ? `<p><b>${esc(E.ifWet)}:</b> ${esc(wet.label.en)}${it.wet.tip?.en ? ` · ${esc(it.wet.tip.en)}` : ''}</p>` : ''}
<p class="src">${esc(E.sources)}: ${srcLinks([...(it.sources || []), ...(it.wet?.sources || [])], 'en')}${it.verify === 'partial' ? ` <span class="flag"><span class="nw">· ⚠️</span> ${esc(E.partialNote)}</span>` : ''}</p>
</article>`;
};
const sectionsEn = (ids) => ids.map((id) => `<h2 id="${id}">${esc(E[`section${capM(id)}`])}</h2>
${lessonsBy[id].map(enLesson).join('\n')}`).join('\n');
const checklistsEn = (ids, level = 3, title = true) => ids.filter((m) => checklists[m]).map((m) => {
  let n = 0;
  const hp = title ? level + 1 : level;
  return `${title ? `<h${level} id="cl-${m}">${esc(checklists[m].title.en)}</h${level}>\n` : ''}${phaseGroups(checklists[m]).map((g) => `${g.p ? `<h${hp} id="${m}-${g.p}">${esc(phaseName(checklists[m], g.p, 'en'))}</h${hp}>\n` : ''}<ol class="steps" role="list" data-guide="${m}" start="${n + 1}" style="counter-reset:c ${n}">${g.items.map((c) => (n++, `<li>${esc(c.en)}${clSrc(c, 'en')}</li>`)).join('')}</ol>`).join('\n')}`;
}).join('\n');
const helplineEn = `<ul class="help">${helplines.helplines.map((h) => `<li><a href="tel:${h.number}"><b>${h.number}</b></a> ${esc(h.who.en)}: ${esc(h.what.en)}</li>`).join('')}</ul>`;
const learnTitleEn = fill(E.learnTitle, { n: nLessons });
const learnEnHtml = seoPage({
  lang: 'en', title: learnTitleEn, desc: E.learnDesc, url: LEARN_EN, thPath: '/learn', enPath: `${EN}/learn`,
  image: '/og/en/default.png',
  ld: { ...learnLd, '@id': `${LEARN_EN}#article`, url: LEARN_EN, mainEntityOfPage: LEARN_EN, headline: E.learnH1, name: learnTitleEn, description: E.learnDesc, inLanguage: 'en', image: `${SITE}/og/en/default.png` },
  main: `<main>
<p class="top"><a href="${EN}/">${esc(ogEn.siteName)}</a><span class="nw"> · <a href="/learn" lang="th" hreflang="th">ภาษาไทย</a></span></p>
<h1>${esc(E.learnH1)}</h1>
<p>${esc(E.learnIntro)}</p>
<p class="tip">${esc(E.intlNote)}</p>
<p><a class="cta" href="${EN}/">${esc(E.playCta)}</a></p>
<p class="src">${esc(E.updated)}: ${updatedOn('en')}</p>
${hazardChips('en')}
${topicIndex('en')}
${sectionsEn(MODE_IDS)}
<h2 id="checklists">${esc(E.checklists)}</h2>
${checklistsEn(GUIDE_IDS)}
${toolLinks('en', allTools)}
<h2 id="helplines">${esc(E.helplines)}</h2>
${helplineEn}
<p>${esc(E.intlNote)}</p>
<p><a class="cta" href="${EN}/">${esc(E.back)}</a></p>
<footer><p>${esc(strings.en.disclaimer)}</p></footer>
</main>`,
});
fs.mkdirSync(path.join(PUB, 'en'), { recursive: true });
writeSeo('en/learn.html', learnEnHtml);
if (thaiLeak(learnEnHtml)) warn('en/learn.html contains Thai text outside Thai-tagged spans (link addresses excepted)');

for (const h of hazardList) {
  const H = capM(h.id);
  const its = h.modes.flatMap((id) => lessonsBy[id]);
  // A hazard with no game yet (quake, heat…) is its guide: n counts its lines.
  const guideOnly = h.guides.filter((g) => !h.modes.includes(g));
  const n = its.length || guideOnly.reduce((a, g) => a + checklists[g].items.length, 0);
  const cites = [...new Set([...its.flatMap((it) => [...(it.sources || []), ...(it.wet?.sources || [])]), ...guideOnly.flatMap((g) => checklists[g].items.flatMap((x) => x.sources || []))])].filter((id) => sources[id]).map((id) => sources[id].url);
  const lists = [...h.modes, ...guideOnly];
  const picture = (lang) => lists.map((g) => `<p class="check"><a href="${lang === 'en' ? EN : ''}/checklist/${g}">${esc(fill((lang === 'en' ? E : S).guidePicture, { title: L2(checklists[g].title, lang) }))}</a></p>`).join('\n');
  const ld = (lang, url, title) => ({
    '@context': 'https://schema.org',
    '@type': 'Article',
    '@id': `${url}#article`, url, mainEntityOfPage: url,
    headline: (lang === 'en' ? E : S)[`hazard${H}H1`], name: title, description: (lang === 'en' ? E : S)[`hazard${H}Desc`],
    inLanguage: lang, dateModified: seoUpdated, image: `${SITE}/og/${lang === 'en' ? 'en/' : ''}checklist-${h.modes[0] || h.guides[0]}.png`,
    isPartOf: { '@id': `${SITE}${lang === 'en' ? EN : ''}/#website` }, about: { '@id': `${SITE}/#game` },
    isAccessibleForFree: true,
    author: PUBLISHER, publisher: PUBLISHER,
    citation: cites,
  });
  const thUrl = `${SITE}/${h.slug}`;
  const titleTh = fill(S[`hazard${H}Title`], { n });
  writeSeo(`${h.slug}.html`, seoPage({
    lang: 'th', title: titleTh, desc: S[`hazard${H}Desc`], url: thUrl, thPath: `/${h.slug}`, enPath: `${EN}/${h.slug}`,
    image: `/og/checklist-${h.modes[0] || h.guides[0]}.png`, ld: ld('th', thUrl, titleTh), prop: propOfHazard(h),
    main: `<main>
<p class="top"><a href="/">${esc(og.siteName)}</a> · <a href="/learn">${esc(fill(S.allLessons, { n: nLessons }))}</a><span class="nw"> · <a href="${EN}/${h.slug}" lang="en" hreflang="en">English</a></span></p>
<h1>${esc(S[`hazard${H}H1`])}</h1>
${jumpRow('th', h, lists)}
${telRow('th', h.modes[0] || h.guides[0])}
${h.modes.length ? `${h.id === 'flood' && kitFile.flood ? `${checklistsTh(lists.slice(0, 1), 2)}
${floodDuring('th')}
${checklistsTh(lists.slice(1), 2)}` : checklistsTh(lists, 2)}
${picture('th')}
${homeLine('th')}
<p>${esc(S[`hazard${H}Intro`])}</p>
${playLinks('th', h.modes)}
${riskLine('th')}
${checkLinks('th', h.modes)}
${toolLinks('th', h)}
${agencyLinks('th', h)}
<p class="src">${esc(S.updated)}: ${updatedOn('th')}</p>
${sectionsTh(h.modes)}` : `${checklistsTh(lists, 2, false)}
${picture('th')}
${homeLine('th')}
<p>${esc(S[`hazard${H}Intro`])}</p>
${riskLine('th')}
${toolLinks('th', h)}
${agencyLinks('th', h)}
<p class="src">${esc(S.updated)}: ${updatedOn('th')}</p>`}
<h2 id="helplines">${esc(S.helplines)}</h2>
${helplineHtml}
${playLinks('th', h.modes)}
${hazardChips('th', h.id)}
<footer><p>${esc(strings.th.disclaimer)}</p></footer>
</main>
${GUIDE_READ_JS}`,
  }));
  const enUrl = `${SITE}${EN}/${h.slug}`;
  const titleEn = fill(E[`hazard${H}Title`], { n });
  const enHtml = seoPage({
    lang: 'en', title: titleEn, desc: E[`hazard${H}Desc`], url: enUrl, thPath: `/${h.slug}`, enPath: `${EN}/${h.slug}`,
    image: `/og/en/checklist-${h.modes[0] || h.guides[0]}.png`, ld: ld('en', enUrl, titleEn), prop: propOfHazard(h),
    main: `<main>
<p class="top"><a href="${EN}/">${esc(ogEn.siteName)}</a> · <a href="${EN}/learn">${esc(fill(E.allLessons, { n: nLessons }))}</a><span class="nw"> · <a href="/${h.slug}" lang="th" hreflang="th">ภาษาไทย</a></span></p>
<h1>${esc(E[`hazard${H}H1`])}</h1>
${jumpRow('en', h, lists)}
${telRow('en', h.modes[0] || h.guides[0])}
${h.modes.length ? `${h.id === 'flood' && kitFile.flood ? `${checklistsEn(lists.slice(0, 1), 2)}
${floodDuring('en')}
${checklistsEn(lists.slice(1), 2)}` : checklistsEn(lists, 2)}
${picture('en')}
${homeLine('en')}
<p>${esc(E[`hazard${H}Intro`])}</p>
<p class="tip">${esc(E.intlNote)}</p>
${playLinks('en', h.modes)}
${riskLine('en')}
${checkLinks('en', h.modes)}
${toolLinks('en', h)}
${agencyLinks('en', h)}
<p class="src">${esc(E.updated)}: ${updatedOn('en')}</p>
${sectionsEn(h.modes)}` : `${checklistsEn(lists, 2, false)}
${picture('en')}
${homeLine('en')}
<p>${esc(E[`hazard${H}Intro`])}</p>
<p class="tip">${esc(E.intlNote)}</p>
${riskLine('en')}
${toolLinks('en', h)}
${agencyLinks('en', h)}
<p class="src">${esc(E.updated)}: ${updatedOn('en')}</p>`}
<h2 id="helplines">${esc(E.helplines)}</h2>
${helplineEn}
${playLinks('en', h.modes)}
${hazardChips('en', h.id)}
<footer><p>${esc(strings.en.disclaimer)}</p></footer>
</main>
${GUIDE_READ_JS}`,
  });
  writeSeo(`en/${h.slug}.html`, enHtml);
  if (thaiLeak(enHtml)) warn(`en/${h.slug}.html contains Thai text outside Thai-tagged spans`);
}

// /uv (v1.14.0): what to do at each UV index level, from WHO's own words, for
// the sister app ภัยรอบบ้าน, whose UV row links here. A page, not a tool.
if (kitFile.uv) {
  const U = kitFile.uv;
  for (const lang of LANGS) {
    const X = lang === 'en' ? E : S;
    const pre = lang === 'en' ? EN : '';
    const url = `${SITE}${pre}/uv`;
    // with the brand, like every other page (visitor audit 5 A3, v1.15.0)
    // the brand, as every other page ends its title ("· Baan Rod Mai?", visitor audit 6)
    const title = `${L2(U.title, lang)} · ${strings[lang].logoA}${strings[lang].logoB}`;
    const heat = HAZARDS.heat;
    const html = seoPage({
      lang, title, desc: L2(U.desc, lang), url, thPath: '/uv', enPath: `${EN}/uv`,
      image: `/og/${lang === 'en' ? 'en/' : ''}uv.png`,
      ld: { '@context': 'https://schema.org', '@type': 'Article', '@id': `${url}#article`, url, mainEntityOfPage: url, headline: L2(U.h1, lang), name: title, description: L2(U.desc, lang), inLanguage: lang, dateModified: seoUpdated, isPartOf: { '@id': `${SITE}${pre}/#website` }, isAccessibleForFree: true, author: PUBLISHER, publisher: PUBLISHER, citation: [...new Set(U.levels.flatMap((l) => l.all.flatMap((x) => x.sources)))].filter((id) => sources[id]).map((id) => sources[id].url) },
      main: `<main>
<p class="top"><a href="${pre}/">${esc((lang === 'en' ? ogEn : og).siteName)}</a> · <a href="${pre}/learn">${esc(fill(X.allLessons, { n: nLessons }))}</a><span class="nw"> · ${lang === 'en' ? '<a href="/uv" lang="th" hreflang="th">ภาษาไทย</a>' : `<a href="${EN}/uv" lang="en" hreflang="en">English</a>`}</span></p>
<h1>${esc(L2(U.h1, lang))}</h1>
<p>${esc(L2(U.intro, lang))}</p>
${riskLine(lang)}
<ul>
${U.levels.map((l) => `<li id="uv-${l.id}"><b>${esc(L2(l.label, lang))}</b>${kitLines(l.all, lang)}${kitSrcSpan(l.all, lang)}</li>`).join('\n')}
</ul>
${(U.notes || []).length ? `<ul>\n${U.notes.map((x) => `<li>${kitText(x, lang)}<br>${kitSrcSpan([x], lang)}</li>`).join('\n')}\n</ul>` : ''}
${U.link ? `<p class="check"><a href="${esc(U.link.url)}" rel="noopener">${esc(U.link.icon || '')} ${esc(L2(U.link.label, lang))}</a></p>` : ''}
${heat ? `<p class="check"><a href="${pre}/${heat.slug}">📋 ${esc(L2(checklists.heat.title, lang))}</a></p>` : ''}
<p class="check"><a href="${pre}/hot">${esc(strings[lang].hubHot)}</a></p>
<p class="src">${esc(X.updated)}: ${updatedOn(lang)}</p>
<h2 id="helplines">${esc(X.helplines)}</h2>
${lang === 'en' ? helplineEn : helplineHtml}
${hazardChips(lang)}
<footer><p>${esc(strings[lang].disclaimer)}</p></footer>
</main>`,
    });
    writeSeo(`${lang === 'en' ? 'en/' : ''}uv.html`, html);
    if (lang === 'en' && thaiLeak(html)) warn('en/uv.html contains Thai text outside Thai-tagged spans');
  }
}

// /kit and /plan: plain pages for the home check and the plan card, with their
// own link preview (a sample card), every line and its sources for search, and
// a button that opens the tool in the app. Shared cards link here (v1.9.0).
{
  const flagLabel = (id, lang) => L2(kitFile.flags.find((f) => f.id === id)?.label, lang);
  const rule = (x, lang) => {
    const X = lang === 'en' ? E : S;
    const q = x.qty || {};
    const unit = L2(q.unit, lang);
    const r = q.perPersonPerDay != null ? fill(X.kitPerPersonDay, { per: q.perPersonPerDay, unit, days: q.days })
      : q.perPerson != null ? fill(X.kitPerPerson, { per: q.perPerson, unit })
      : q.days != null && q.people ? fill(X.kitDaysPeople, { days: q.days })
      : q.days != null ? fill(X.kitDays, { days: q.days }) : '';
    return [r, x.for ? fill(X.kitIf, { who: flagLabel(x.for, lang) }) : ''].filter(Boolean).join(' · ');
  };
  const src = (x, lang) => `<span class="src">${esc((lang === 'en' ? E : S).sources)}: ${srcLinks(x.sources, lang)}${x.verify !== 'verified' ? ` <span class="flag"><span class="nw">· ⚠️</span> ${esc((lang === 'en' ? E : S).partialNote)}</span>` : ''}</span>`;
  // The fridge (v1.10.0): each part with how long it keeps, then what holds however long;
  // since v1.11.0 food by food (what to throw out, what to keep) under the fridge and the freezer.
  const F = kitFile.fridge;
  const keeps = (p, lang) => {
    const X = lang === 'en' ? E : S;
    if (!p.cond) return [p.ok && !L2(p.ok, lang).includes('{') ? L2(p.ok, lang) : '', L2(p.note, lang)].filter(Boolean).join(' ');
    const sep = lang === 'en' ? ', ' : ' ';
    if (p.hoursBy) return `${F.freezer.map((z) => `${L2(z.label, lang)}: ${fill(X.fridgeKeeps, { h: p.hoursBy[z.id] })}`).join(' · ')}${sep}${L2(p.cond, lang)}`;
    return `${fill(X.fridgeKeeps, { h: p.hours })}${sep}${L2(p.cond, lang)}`;
  };
  const FU = (lang) => kitFile.ui[lang];
  const foodList = (xs, lang) => xs.map((f) => `${f.icon} ${L2(f.label, lang)}`).join(' · ');
  const frozenLine = (f, lang) => {
    const v = (x) => FU(lang)[x === 'refreeze' ? 'fridgeRefreeze' : 'fridgeDiscard'];
    if (f.crystals === f.thawed) return `${f.icon} ${L2(f.label, lang)}: ${f.crystals === 'discard' ? FU(lang).fridgeMelting : v(f.crystals)}`;
    return `${f.icon} ${L2(f.label, lang)}: ${FU(lang).fridgeCrystals} → ${v(f.crystals)}, ${FU(lang).fridgeThawed} → ${v(f.thawed)}`;
  };
  const after = (p, lang) => {
    const X = lang === 'en' ? E : S;
    const lower = (x) => (lang === 'en' ? x.replace(/^./, (c) => c.toLowerCase()) : x);
    if (p.id === 'fridge') {
      return `<br>${esc(X.fridgeAfter)}<br>${esc(FU(lang).fridgeToss)}: ${esc(foodList(F.foods.filter((f) => f.after === 'discard'), lang))}<br>${esc(FU(lang).fridgeKeep)}: ${esc(foodList(F.foods.filter((f) => f.after === 'keep'), lang))}<br>${esc(FU(lang).fridgeOther)}`;
    }
    if (p.id === 'freezer') return `<br>${esc(X.fridgeAfter)} ${esc(lower(L2(p.over, lang)))}<br>${F.frozen.map((f) => esc(frozenLine(f, lang))).join('<br>')}`;
    if (p.cond || p.overAs) return `<br>${esc(X.fridgeAfter)} ${esc(lower(L2(p.over, lang)))}`;
    return '';
  };
  const fridgeRows = (lang) => [
    ...F.parts.map((p) => `<li><b>${esc(p.icon)} ${esc(L2(p.label, lang))}</b> · ${esc(keeps(p, lang))}${after(p, lang)}<br>${src({ sources: [...new Set([...p.sources, ...(p.id === 'fridge' ? F.foods : p.id === 'freezer' ? F.frozen : []).flatMap((f) => f.sources)])], verify: p.verify }, lang)}</li>`),
    ...F.always.map((a) => `<li><b>${esc(a.icon)} ${esc(L2(a.text, lang))}</b><br>${src(a, lang)}</li>`),
  ].join('\n');
  // Dust today (v1.10.0): each colour with its band and what each group does.
  const A = kitFile.air;
  const airRows = (lang) => A.levels.map((l, i) => {
    const X = lang === 'en' ? E : S;
    const prev = A.levels[i - 1];
    const band = l.pm == null ? `${(prev.pm + 0.1).toFixed(1)}+` : `${prev ? (prev.pm + 0.1).toFixed(1) : '0'}–${l.pm.toFixed(1)}`;
    const aqi = l.aqi == null ? `${prev.aqi + 1}+` : `${prev ? prev.aqi + 1 : 0}–${l.aqi}`;
    // A line from another agency than the PCD's notice says whose it is.
    const by = (x) => { const a = sources[x.sources[0]]?.agency; return a === 'กรมควบคุมมลพิษ' ? '' : ` ${fill(kitFile.ui[lang].airBy, { agency: lang === 'en' ? E.agencies?.[a] || a : a })}`; };
    const part = (head, xs) => (xs.length ? `<br>${esc(head)} ${esc(xs.map((x) => `${L2(x, lang)}${by(x)}`).join(' · '))}` : '');
    const ids = [...new Set([...l.all, ...l.risk, ...l.chronic].flatMap((x) => x.sources))];
    return `<li><b><span class="dot" style="background:${esc(l.colour)}"></span> ${esc(L2(l.label, lang))}</b> · PM2.5 ${band} µg/m³ · AQI ${aqi}${part(X.airForAll, l.all)}${part(X.airForRisk, l.risk)}${part(X.airForChronic, l.chronic)}<br>${src({ sources: ids, verify: 'verified' }, lang)}</li>`;
  }).join('\n') + (A.baby ? `\n<li><b>${esc(A.baby.icon)} ${esc(L2(A.baby, lang))}</b><br>${src(A.baby, lang)}</li>` : '');
  // Which mask (v1.12.0): when, by colour (the same lines as dust today), then each
  // situation with its lines, then how to wear one; every line with its sources.
  const M = kitFile.mask;
  const mline = (x, lang) => `${esc(L2(x, lang))}${x.verify !== 'verified' ? ' ⚠️' : ''}`;
  const mrow = (head, xs, lang) => `<li><b>${esc(head)}</b><br>${xs.map((x) => mline(x, lang)).join('<br>')}<br>${src({ sources: [...new Set(xs.flatMap((x) => x.sources))], verify: xs.every((x) => x.verify === 'verified') ? 'verified' : 'partial' }, lang)}</li>`;
  const maskRows = (lang) => {
    const X = lang === 'en' ? E : S;
    const lbl = (x) => L2(x.label, lang);
    const when = A.levels.map((l) => `${L2(l.label, lang).split(' · ')[0]}: ${l.all.some((x) => x.mask) ? X.maskWhenAll : l.risk.some((x) => x.mask) ? X.maskWhenRisk : X.maskWhenNone}`).join(' · ');
    const risk = M.who.filter((x) => x.risk).map(lbl).join(', ');
    const dust = M.why.find((x) => x.id === 'dust');
    return [
      `<li><b>${esc(dust.icon)} ${esc(lbl(dust))}</b><br>${esc(X.maskWhen)} ${esc(when)}<br>${esc(fill(X.maskRisk, { who: risk }))}<br>${['adult', 'risk', 'kid'].map((k) => mline(M.dust.type[k], lang)).join('<br>')}<br>${mline(M.dust.doctor, lang)} (${esc(lbl(M.who.find((x) => x.doctor)))})<br>${M.dust.always.map((x) => mline(x, lang)).join('<br>')}<br>${esc(A.baby.icon)} ${mline(A.baby, lang)}<br>${src({ sources: [...new Set([...A.levels.flatMap((l) => [...l.all, ...l.risk].filter((x) => x.mask)), ...Object.values(M.dust.type), M.dust.doctor, ...M.dust.always, A.baby].flatMap((x) => x.sources))], verify: 'partial' }, lang)}</li>`,
      ...M.what.map((w) => mrow(`${M.why.find((x) => x.id === 'clean').icon} ${lbl(M.why.find((x) => x.id === 'clean'))}: ${lbl(w)}`, [...M.clean[w.id].lines, ...M.clean.always], lang)),
      ...['sick', 'chem', 'fire'].map((k) => { const w = M.why.find((x) => x.id === k); return mrow(`${w.icon} ${lbl(w)}: ${L2(M.status[M[k].status], lang)}`, M[k].lines, lang); }),
      mrow(`😷 ${X.maskHowTitle}`, [...M.card.fit, ...M.card.change, ...M.card.buy, ...M.card.cant], lang),
    ].join('\n');
  };
  // v1.13.0: the six tools' pages, every line with its sources.
  const li = (head, xs, lang, extra = '') => `<li><b>${esc(head)}</b>${extra}${xs.length ? `<br>${xs.map((x) => mline(x, lang)).join('<br>')}` : ''}<br>${src({ sources: [...new Set(xs.flatMap((x) => x.sources))], verify: xs.every((x) => x.verify === 'verified') ? 'verified' : 'partial' }, lang)}</li>`;
  const KU = (lang) => kitFile.ui[lang];
  const H = kitFile.hot;
  const hotRows = (lang) => [
    ...H.levels.map((l) => li(`${L2(l.label, lang)} · ${l.hi ? `${l.lo}–${l.hi}` : `${l.lo}+`} °C`, [...l.all, ...(l.risk || [])], lang, `<span class="dot" style="background:${esc(l.colour)}"></span>`)),
    li(KU(lang).hotRisk, [H.risk], lang),
    li(KU(lang).hotSigns.replace(/^\S+\s/, ''), [H.signs, H.sweat], lang),
    li(KU(lang).hotAid, H.aid, lang),
    // the whole tool rests on news reports quoting the agencies (#90): said once, since every line is "verified"
    // against those reports (visitor audit 5 A2, v1.15.0)
    H.verify !== 'verified' && H.note ? `<li class="src">${esc(L2(H.note, lang))}</li>` : '',
  ].join('\n');
  const waterRule = kitFile.items.find((x) => x.id === 'water');
  const waterRows = (lang) => [
    `<li><b>${esc(fill(KU(lang).waterRule, { per: waterRule.qty.perPersonPerDay }))}</b><br>${esc(rule(waterRule, lang))}<br>${src(waterRule, lang)}</li>`,
    ...kitFile.water.lines.map((x) => `<li>${mline(x, lang)}<br>${src(x, lang)}</li>`),
  ].join('\n');
  const T = kitFile.tank;
  const tankRows = (lang) => [
    ...T.types.map((x) => `<li><b>${esc(L2(x.label, lang))}</b> · ${x.per1000} ${esc(L2(x.unit, lang))} / 1,000 ${lang === 'en' ? 'litres' : 'ลิตร'}${x.dissolve ? `<br>${mline(x.dissolve, lang)}` : ''}<br>${src({ sources: x.sources, verify: 'verified' }, lang)}</li>`),
    li(KU(lang).tankSteps, T.steps, lang),
    li(KU(lang).tankSafety, T.safety, lang),
  ].join('\n');
  const I = kitFile.info;
  const infoRows = (lang) => [
    `<li><b>${esc(KU(lang).infoCardTitle)}</b><br>${I.fields.map((f) => `${esc(f.icon)} ${esc(L2(f.label, lang))}`).join(' · ')}</li>`,
    li(KU(lang).infoWhy, I.why, lang),
    li(KU(lang).infoKeep, I.keep, lang),
    li(KU(lang).infoCall.replace(/^\S+\s/, ''), I.call, lang),
  ].join('\n');
  const SF = kitFile.safe;
  const safeRows = (lang) => [
    `<li><b>${esc(KU(lang).safeQ)}</b><br>${SF.status.map((x) => `${esc(x.icon)} ${esc(L2(x.label, lang))}${x.calls ? ` (${esc(KU(lang).safeCallFirst)}: ${x.calls.join(', ')})` : ''}`).join('<br>')}<br>${esc(KU(lang).safePrivacy)}</li>`,
    ...SF.lines.map((x) => `<li>${mline(x, lang)}<br>${src(x, lang)}</li>`),
  ].join('\n');
  const BG = kitFile.bag;
  const flagName = (id, lang) => L2(kitFile.flags.find((f) => f.id === id)?.label, lang);
  const bagRows = (lang) => [
    `<li><b>${esc(L2(BG.what, lang))}</b><br>${src(BG.what, lang)}</li>`,
    ...BG.every.map((x) => `<li><b>${esc(x.icon)} ${esc(L2(x.label, lang))}</b><br>${src(x, lang)}</li>`),
    ...Object.entries(BG.extra).flatMap(([k, xs]) => xs.map((x) => `<li><b>${esc(x.icon)} ${esc(L2(x.label, lang))}</b> · ${esc(fill((lang === 'en' ? E : S).kitIf, { who: flagName(k, lang) }))}<br>${src(x, lang)}</li>`)),
    `<li>${mline(BG.check, lang)}<br>${src(BG.check, lang)}</li>`,
  ].join('\n');
  const privacyKey = { kit: 'privacy', plan: 'planPrivacy', fridge: 'fridgePrivacy', air: 'airPrivacy', mask: 'maskPrivacy', hot: 'hotPrivacy', water: 'waterPrivacy', tank: 'tankPrivacy', info: 'infoPrivacy', safe: 'safePrivacy', bag: 'bagPrivacy' };
  const nextTool = { kit: 'bag', plan: 'info', fridge: 'water', air: 'mask', mask: 'air', hot: 'water', water: 'kit', tank: 'mask', info: 'plan', safe: 'plan', bag: 'kit' };
  const rowsFor = { fridge: fridgeRows, air: airRows, mask: maskRows, hot: hotRows, water: waterRows, tank: tankRows, info: infoRows, safe: safeRows, bag: bagRows };
  const tools = { kit: kitFile.items, plan: kitFile.plan };
  for (const tool of TOOL_IDS) {
    for (const lang of LANGS) {
      const X = lang === 'en' ? E : S;
      const pre = lang === 'en' ? EN : '';
      const url = `${SITE}${pre}/${tool}`;
      const rows = rowsFor[tool] ? rowsFor[tool](lang) : tools[tool].map((x) => `<li><b>${esc(x.icon)} ${esc(L2(x.label, lang))}</b>${tool === 'kit' && rule(x, lang) ? ` · ${esc(rule(x, lang))}` : ''}${tool === 'plan' && x.hint ? `<br>${esc(L2(x.hint, lang))}` : ''}${(x.sources || []).length ? `<br>${src(x, lang)}` : ''}</li>`).join('\n');
      const title = X[`${tool}PageTitle`];
      const html = seoPage({
        lang, title, desc: X[`${tool}PageDesc`], url, thPath: `/${tool}`, enPath: `${EN}/${tool}`,
        image: `/og/${lang === 'en' ? 'en/' : ''}${tool}.png`,
        ld: { '@context': 'https://schema.org', '@type': 'WebPage', '@id': `${url}#page`, url, name: title, description: X[`${tool}PageDesc`], inLanguage: lang, dateModified: seoUpdated, isPartOf: { '@id': `${SITE}${pre}/#website` }, isAccessibleForFree: true },
        main: `<main>
<p class="top"><a href="${pre}/">${esc((lang === 'en' ? ogEn : og).siteName)}</a> · <a href="${pre}/learn">${esc(fill(X.allLessons, { n: nLessons }))}</a><span class="nw"> · ${lang === 'en' ? `<a href="/${tool}" lang="th" hreflang="th">ภาษาไทย</a>` : `<a href="${EN}/${tool}" lang="en" hreflang="en">English</a>`}</span></p>
<h1>${esc(X[`${tool}PageH1`])}</h1>
<p class="play"><a class="cta" href="${pre}/?open=${tool}">${esc(X[`${tool}PageCta`])}</a></p>
<p>${esc(X[`${tool}PageIntro`])}</p>
<p class="tip">🔒 ${esc(L2({ th: kitFile.ui.th[privacyKey[tool]], en: kitFile.ui.en[privacyKey[tool]] }, lang))}</p>
${['air', 'hot', 'mask'].includes(tool) ? riskLine(lang) : ''}
<h2>${esc(X[`${tool}PageList`])}</h2>
<ol class="steps" role="list">
${rows}
</ol>
<p class="play"><a class="cta" href="${pre}/?open=${tool}">${esc(X[`${tool}PageCta`])}</a></p>
<p class="check"><a href="${pre}/${nextTool[tool]}">${esc(strings[lang][`hub${capM(nextTool[tool])}`])}</a></p>
<p class="src">${esc(X.updated)}: ${updatedOn(lang)}</p>
<h2 id="helplines">${esc(X.helplines)}</h2>
${lang === 'en' ? helplineEn : helplineHtml}
${hazardChips(lang)}
<footer><p>${esc(strings[lang].disclaimer)}</p></footer>
</main>`,
      });
      writeSeo(`${lang === 'en' ? 'en/' : ''}${tool}.html`, html);
      if (lang === 'en' && thaiLeak(html)) warn(`en/${tool}.html contains Thai text outside Thai-tagged spans`);
    }
  }
  // /tools (v1.12.0): every tool by when it is used, then the agencies' own pages.
  for (const lang of LANGS) {
    const X = lang === 'en' ? E : S;
    const pre = lang === 'en' ? EN : '';
    const url = `${SITE}${pre}/tools`;
    const KU = kitFile.ui[lang];
    const group = (g) => (config.tools || []).filter((x) => x.group === g).map((x) => `<li><a class="tool-a" href="${pre}/${x.id}"><b>${esc(x.icon)} ${esc(strings[lang][`hub${capM(x.id)}`])}</b></a> · ${esc(strings[lang][`hub${capM(x.id)}Sub`])}</li>`).join('\n');
    // a.tool-a: 44 px tall like every other link (visitor audit 5 A6, v1.15.0: 19 px rows of agency links)
    const links = kitFile.links.list.map((x) => `<li><a class="tool-a" href="${esc(x.url)}" rel="noopener">${esc(x.icon)} ${esc(L2(x.label, lang))}</a> · ${esc(lang === 'en' ? E.agencies?.[x.by] || x.by : x.by)} · ${esc(KU[x.kind === 'line' ? 'toolsLine' : 'toolsWeb'])}${x.note ? `<br>${esc(L2(x.note, lang))}<br>${src(x.note, lang)}` : ''}${x.warn ? `<br>🚫 ${esc(L2(x.warn, lang))}<br>${src(x.warn, lang)}` : ''}</li>`).join('\n');
    const AL = kitFile.alerts;
    const steps = (o) => `<p><b>${esc(o.label)}</b></p><ol>${o.steps.map((x) => `<li>${esc(L2(x, lang))}</li>`).join('')}</ol>`;
    const alerts = `<h2 id="alerts">📲 ${esc(L2(AL.title, lang))}</h2>
<p>${esc(L2(AL.intro, lang))}</p>
${steps(AL.ios)}
${steps(AL.android)}
<p>${esc(L2(AL.note, lang))}</p>
<ul>${AL.know.map((x) => `<li>${esc(x.icon)} ${esc(L2(x, lang))}</li>`).join('')}</ul>
${src({ sources: [...new Set([AL.intro, AL.note, ...AL.know].flatMap((x) => x.sources))], verify: AL.verify }, lang)}`;
    const checked = kitFile.links.list.map((x) => x.checked).sort()[0];
    const html = seoPage({
      lang, title: X.toolsPageTitle, desc: X.toolsPageDesc, url, thPath: '/tools', enPath: `${EN}/tools`,
      image: `/og/${lang === 'en' ? 'en/' : ''}tools.png`,
      ld: { '@context': 'https://schema.org', '@type': 'CollectionPage', '@id': `${url}#page`, url, name: X.toolsPageTitle, description: X.toolsPageDesc, inLanguage: lang, dateModified: seoUpdated, isPartOf: { '@id': `${SITE}${pre}/#website` }, isAccessibleForFree: true },
      main: `<main>
<p class="top"><a href="${pre}/">${esc((lang === 'en' ? ogEn : og).siteName)}</a> · <a href="${pre}/learn">${esc(fill(X.allLessons, { n: nLessons }))}</a><span class="nw"> · ${lang === 'en' ? '<a href="/tools" lang="th" hreflang="th">ภาษาไทย</a>' : `<a href="${EN}/tools" lang="en" hreflang="en">English</a>`}</span></p>
<h1>${esc(X.toolsPageH1)}</h1>
<p class="play"><a class="cta" href="${pre}/?open=tools">${esc(X.toolsPageCta)}</a></p>
<p>${esc(X.toolsPageIntro)}</p>
<h2>${esc(KU.toolsHome)}</h2>
<ul>
${group('home')}
</ul>
<h2>${esc(KU.toolsNow)}</h2>
<ul>
${group('now')}
</ul>
<p class="check"><a href="${pre}/?open=guide">${esc(`📋 ${strings[lang].hubGuide}`)}</a></p>
<p class="check"><a href="${pre}/print">${esc(X.printNav)}</a></p>
${alerts}
<h2 id="links">${esc(X.toolsPageLinks)}</h2>
<ul>
${links}
</ul>
<p class="src">${esc(fill(KU.toolsLinksNote, { date: checked }))}</p>
<h2 id="helplines">${esc(X.helplines)}</h2>
${lang === 'en' ? helplineEn : helplineHtml}
${hazardChips(lang)}
<footer><p>${esc(strings[lang].disclaimer)}</p></footer>
</main>`,
    });
    writeSeo(`${lang === 'en' ? 'en/' : ''}tools.html`, html);
    if (lang === 'en' && thaiLeak(html)) warn('en/tools.html contains Thai text outside Thai-tagged spans');
  }
}

let postsInfo = '';
// /posts: the carousel images and their post text, for whoever posts on the
// game's pages. Not for search (noindex, not in the sitemap). Images come from
// `npm run images`; a missing one is a warning, the page still lists it.
{
  const C = { config, strings, carousel, items: itemsFile.items, sources, checklists, helplines: helplines.helplines };
  const K = carousel.th;
  const sets = carouselSets(C, SITE, 'th');
  const missing = sets.flatMap((x) => x.pages.map((p) => `${x.dir}/${p.file}`)).filter((f) => !fs.existsSync(path.join(PUB, f)));
  if (missing.length) warn(`${missing.length} carousel image(s) missing, e.g. ${missing[0]}: run npm run images -- --only share/carousel`);
  else {
    let seen = null;
    try { seen = JSON.parse(fs.readFileSync(path.join(PUB, 'share/carousel/manifest.json'), 'utf8')).hash; } catch { /* none yet */ }
    if (seen !== await carouselHash(C, SITE, 'th')) warn('the carousel images are older than the lesson text or the site address: run npm run images -- --only share/carousel');
  }
  const postsHtml = `<!doctype html>
<html lang="th">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<meta name="theme-color" content="#FFF4E3">
<title>${esc(K.postsTitle)}</title>
<link rel="icon" href="/icons/icon.svg" type="image/svg+xml">
<style>
${SEO_CSS}
.imgs{display:grid;grid-template-columns:repeat(2,1fr);gap:8px;margin:10px 0}.imgs img{display:block;width:100%;height:auto;border-radius:10px;background:#fff}.imgs.one{grid-template-columns:1fr}
textarea{display:block;width:100%;min-height:220px;box-sizing:border-box;font:inherit;font-size:.95em;padding:10px;border:2px solid #f2c48d;border-radius:12px;background:#fff;color:inherit}
button.cta{border:0;font:inherit;font-weight:600;cursor:pointer;margin-top:10px}
</style>
</head>
<body>
<main>
<p class="top"><a href="/">${esc(og.siteName)}</a> · <a href="/learn">${esc(fill(S.allLessons, { n: nLessons }))}</a></p>
<h1>${esc(K.postsTitle)}</h1>
<p>${esc(K.postsIntro)}</p>
${sets.map((x) => `<section id="${x.slug}">
<h2>${esc(S[`hazard${capM(x.hazard)}Nav`])}</h2>
<p class="src">${esc(fill(K.postsImages, { n: x.pages.length }))} · <a href="/${x.slug}">${esc(SITE.replace(/^https?:\/\//, ''))}/${x.slug}</a></p>
<div class="imgs">${x.pages.map((p) => `<img src="/${x.dir}/${p.file}" width="1080" height="1350" loading="lazy" alt="${esc(`${p.page}/${p.pages}`)}">`).join('')}</div>
<textarea readonly id="cap-${x.slug}" aria-label="${esc(K.postsCopy)}">${esc(x.caption)}</textarea>
<button class="cta" type="button" data-copy="cap-${x.slug}">${esc(K.postsCopy)}</button>
</section>`).join('\n')}
<section id="guides">
<h2>${esc(K.guidesTitle)}</h2>
<p>${esc(K.guidesIntro)}</p>
${GUIDES.map((g) => `<h3>${esc(g.icon)} ${esc(strings.th[`guide${capM(g.id)}`])}</h3>
<div class="imgs"><img src="/share/checklist-${g.id}.png" width="1080" height="1920" loading="lazy" alt="${esc(checklists[g.id].title.th)}"></div>
<textarea readonly id="cap-guide-${g.id}" aria-label="${esc(K.postsCopy)}">${esc(fill(K.guideCaption, { title: checklists[g.id].title.th, url: `${SITE}/checklist/${g.id}` }))}</textarea>
<button class="cta" type="button" data-copy="cap-guide-${g.id}">${esc(K.postsCopy)}</button>`).join('\n')}
</section>
<section id="tools">
<h2>${esc(K.toolsTitle)}</h2>
<p>${esc(K.toolsIntro)}</p>
${(config.tools || []).map((x) => `<h3>${esc(x.icon)} ${esc(S[x.id + 'PageH1'])}</h3>
<div class="imgs one"><img src="/og/${x.id}.png" width="1200" height="630" loading="lazy" alt="${esc(S[x.id + 'PageH1'])}"></div>
<textarea readonly id="cap-tool-${x.id}" aria-label="${esc(K.postsCopy)}">${esc(fill(K.toolCaption, { icon: x.icon, title: S[x.id + 'PageH1'], desc: S[x.id + 'PageDesc'], url: `${SITE}/${x.id}` }))}</textarea>
<button class="cta" type="button" data-copy="cap-tool-${x.id}">${esc(K.postsCopy)}</button>`).join('\n')}
</section>
<footer><p>${esc(strings.th.disclaimer)}</p></footer>
</main>
<script>
for (const b of document.querySelectorAll('[data-copy]')) b.addEventListener('click', async () => {
  const t = document.getElementById(b.dataset.copy);
  try { await navigator.clipboard.writeText(t.value); } catch { t.select(); document.execCommand('copy'); }
  b.textContent = ${JSON.stringify(K.postsCopied)};
});
</script>
</body>
</html>
`;
  fs.writeFileSync(path.join(PUB, 'posts.html'), postsHtml);
  postsInfo = `posts.html: ${sets.length} carousel sets, ${sets.reduce((a, x) => a + x.pages.length, 0)} images${missing.length ? ` (${missing.length} missing)` : ''}${carouselPartial.length ? `; lessons under review: ${carouselPartial.join(', ')}` : ''}`;
}

// /print and /en/print (v1.17.0, KNOWN_ISSUES #84, ROADMAP P5b): the nine guides for paper, one per
// A4 page, for a village notice board, to hand out, or for someone who doesn't use a phone. Each page
// has the date, the guide's helplines with whom they reach, its sources and a QR code to its page.
// The QR codes are drawn here (qrcode-generator, a dev dependency, so nothing runs on the phone) and
// written to /qr/ for the app's own print; without the package the committed files are used.
let printInfo = '';
{
  let qrcode = null;
  try { qrcode = createRequire(import.meta.url)('qrcode-generator'); } catch { /* not installed */ }
  // One <path> of horizontal runs, 4 modules of quiet zone, black on white (scanners need the contrast).
  const qrSvg = (url) => {
    const q = qrcode(0, 'M');
    q.addData(url);
    q.make();
    const n = q.getModuleCount();
    const m = 4;
    let d = '';
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        if (!q.isDark(r, c)) continue;
        let e = c;
        while (e + 1 < n && q.isDark(r, e + 1)) e++;
        d += `M${c + m} ${r + m}h${e - c + 1}v1h-${e - c + 1}z`;
        c = e;
      }
    }
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n + 2 * m} ${n + 2 * m}" shape-rendering="crispEdges"><title>${esc(url)}</title><rect width="100%" height="100%" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
  };
  fs.mkdirSync(path.join(PUB, 'qr/en'), { recursive: true });
  // A code leads to the guide's hazard page, which opens without the app and gives each line its
  // sources: a game guide's list on it (/flood#cl-prepare), else the page that is the guide (/landslide).
  const MODE_IDS = config.modes.map((m) => m.id);
  const guidePath = (id, lang) => {
    const g = GUIDES.find((x) => x.id === id);
    const slug = config.hazards[g.hazard].slug;
    return `${lang === 'en' ? EN : ''}/${slug}${MODE_IDS.includes(id) ? `#cl-${id}` : ''}`;
  };
  const qrFor = (id, lang) => {
    const rel = `qr/${lang === 'en' ? 'en/' : ''}checklist-${id}.svg`;
    const url = `${SITE}${guidePath(id, lang)}`;
    if (qrcode) {
      const svg = qrSvg(url);
      fs.writeFileSync(path.join(PUB, rel), `${svg}\n`);
      return svg;
    }
    if (fs.existsSync(path.join(PUB, rel))) return fs.readFileSync(path.join(PUB, rel), 'utf8').trim();
    warn(`${rel} is missing and qrcode-generator isn't installed (npm install): the print pack has no QR code`);
    return '';
  };
  if (!qrcode) warn('qrcode-generator is not installed: the print pack keeps the committed QR codes (npm install)');
  // Agencies once, a news report marked, as on the pages.
  const printAgencies = (ids, lang) => [...new Set(ids.filter((id) => sources[id]).map((id) => {
    const ag = sources[id].agency;
    const name = lang === 'en' ? (seo.en.agencies?.[ag] || ag) : ag;
    return `${name}${sources[id].kind === 'secondary' ? (lang === 'en' ? E : S).srcNews : ''}`;
  }))].join(' · ');
  for (const lang of LANGS) {
    const X = lang === 'en' ? E : S;
    const pre = lang === 'en' ? EN : '';
    const host = SITE.replace(/^https?:\/\//, '');
    const sections = GUIDES.filter((g) => checklists[g.id]).map((g) => {
      const list = checklists[g.id];
      // a game guide's lines carry no sources of their own: its mode's lessons do
      const ids = MODE_IDS.includes(g.id) ? itemsFile.items.filter((it) => it.mode === g.id).flatMap((it) => [...(it.sources || []), ...(it.wet?.sources || [])]) : list.items.flatMap((c) => c.sources || []);
      const partial = list.items.some((c) => c.verify === 'partial');
      const groups = phaseGroups(list).map((gr) => `${gr.p ? `<h3>${esc(phaseName(list, gr.p, lang))}</h3>\n` : ''}<ul>${gr.items.map((c) => `<li><span class="box" aria-hidden="true"></span><span>${esc(c[lang])}${c.verify === 'partial' ? ' ⚠️' : ''}</span></li>`).join('')}</ul>`).join('\n');
      const calls = callsOf(g.id).map((x) => `<b>${x.number}</b> ${esc(L2(x.short, lang))}`).join(' · ');
      return `<section class="pp" id="pp-${g.id}">
<p class="pp-head"><b>${esc((lang === 'en' ? ogEn : og).siteName)}</b> · ${esc(X.updated)}: ${updatedOn(lang)}</p>
<h2>${esc(g.icon)} ${esc(list.title[lang])}</h2>
${groups}
<div class="pp-foot">
<div class="pp-info">
<p class="pp-calls">☎️ <b>${esc(strings[lang].clHelpLabel)}:</b> ${calls}</p>
<p class="pp-src">${esc(X.sources)}: ${esc(printAgencies(ids, lang))}</p>
${partial ? `<p class="pp-src">${esc(strings[lang].guidePartial)}</p>` : ''}
<p class="pp-src">${esc(strings[lang].disclaimer)}</p>
</div>
<figure class="pp-qr">${qrFor(g.id, lang)}<figcaption>${esc(X.printScan)}<br>${esc(`${host}${guidePath(g.id, lang)}`)}</figcaption></figure>
</div>
</section>`;
    }).join('\n');
    const other = lang === 'en' ? '<a href="/print" lang="th">ภาษาไทย</a>' : '<a href="/en/print" lang="en">English</a>';
    const html = `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<meta name="theme-color" content="#FFF4E3">
<title>${esc(X.printPageTitle)}</title>
<meta name="description" content="${esc(X.printPageDesc)}">
<link rel="icon" href="/icons/icon.svg" type="image/svg+xml">
<style>
${SEO_CSS}
.pp{background:#fff;border:2px solid #f2c48d;border-radius:14px;padding:12px 14px;margin:16px 0}
.pp h2{margin:4px 0 2px;font-size:1.3em}.pp h3{margin:10px 0 0;font-size:1em;color:#6b5a4a}
.pp ul{list-style:none;margin:4px 0;padding:0}.pp li{display:flex;gap:8px;margin:4px 0}
.pp .box{flex:0 0 14px;height:14px;margin-top:.35em;border:2px solid #2b2118;border-radius:3px}
.pp-head{margin:0;font-size:.85em;color:#6b5a4a}
.pp-foot{display:flex;flex-wrap:wrap;gap:12px;align-items:flex-end;justify-content:space-between;margin-top:10px;padding-top:8px;border-top:1px dashed #d9c3a5}
.pp-info{flex:1 1 200px}.pp-info p{margin:2px 0;font-size:.85em}
.pp-qr{flex:0 0 auto;margin:0 auto;text-align:center}.pp-qr svg{display:block;width:132px;height:132px;margin:0 auto}
.pp-qr figcaption{max-width:180px;font-size:.72em;color:#6b5a4a;overflow-wrap:anywhere}
button.cta{border:0;font:inherit;font-weight:600;cursor:pointer}
[hidden]{display:none!important}
@media print{@page{size:A4;margin:12mm}html,body{background:#fff}body{font-size:15pt;line-height:1.45}
.no-print{display:none!important}main{max-width:none;margin:0;padding:0}
.pp{border:0;border-radius:0;margin:0;padding:0;break-after:page;page-break-after:always}.pp:last-of-type{break-after:auto;page-break-after:auto}
.pp h2{font-size:24pt}.pp h3{font-size:15pt;margin-top:4mm}.pp li{margin:2mm 0;break-inside:avoid}.pp .box{flex-basis:5mm;height:5mm;border-width:1.5px}
.pp-head,.pp-info p{font-size:11pt}.pp-foot{margin-top:6mm;padding-top:4mm}
.pp-qr svg{width:40mm;height:40mm}.pp-qr figcaption{max-width:80mm;font-size:10pt}.src a,.top{display:none}}
</style>
</head>
<body>
<main>
<div class="no-print">
<p class="top"><a href="${pre}/">${esc((lang === 'en' ? ogEn : og).siteName)}</a> · <a href="${pre}/tools">${esc(X.toolsPageH1)}</a><span class="nw"> · ${other}</span></p>
<h1>${esc(X.printH1)}</h1>
<p>${esc(X.printIntro)}</p>
<p class="play"><button class="cta" type="button" id="pp-print">${esc(X.printBtn)}</button><a class="cta" id="pp-browser" href="?openExternalBrowser=1" hidden>${esc(X.printOpenBrowser)}</a></p>
<p class="src">${esc(X.printInLine)}</p>
<p class="check">${GUIDES.filter((g) => checklists[g.id]).map((g) => `<a href="#pp-${g.id}">${esc(g.icon)} ${esc(strings[lang][`guide${capM(g.id)}`])}</a>`).join(' · ')}</p>
</div>
${sections}
</main>
<script>document.getElementById('pp-print').addEventListener('click', () => window.print());
if (navigator.userAgent.includes(' Line/')) { document.getElementById('pp-print').hidden = true; document.getElementById('pp-browser').hidden = false; }</script>
</body>
</html>
`;
    write(`${lang === 'en' ? 'en/' : ''}print.html`, html);
  }
  printInfo = `print.html, en/print.html: ${GUIDES.length} guides, ${qrcode ? 'QR codes drawn' : 'committed QR codes'}`;
}

// robots.txt: everyone, including AI search and AI assistants, may read the
// public pages; only the event endpoint is off limits.
// A real "not found" page: Cloudflare Pages answers unknown addresses with it
// and status 404 (without one, every address was the start screen with a 200).
writeSeo('404.html', seoPage({
  lang: 'th', title: `${S.notFoundTitle} · ${og.siteName}`, desc: S.notFoundBody, url: `${SITE}/`, thPath: '/', enPath: `${EN}/`,
  image: '/og/default.png', ld: null,
  main: `<main>
<h1>${esc(S.notFoundTitle)} <span class="en" lang="en">${esc(E.notFoundTitle)}</span></h1>
<p>${esc(S.notFoundBody)}</p>
<p class="en" lang="en">${esc(E.notFoundBody)}</p>
<p class="play"><a class="cta" href="/">${esc(og.siteName)}</a> <a class="cta" href="/?open=guide">${esc(strings.th.hubGuide)}</a></p>
<p class="check"><a href="/learn">${esc(fill(S.allLessons, { n: nLessons }))}</a> · <a href="${EN}/" lang="en">English</a></p>
</main>`,
}).replace('<meta charset="utf-8">', '<meta charset="utf-8">\n<meta name="robots" content="noindex">'));
// An English "not found" page for /en/… (v1.15.0, #83 B24): Cloudflare Pages serves the nearest 404.html up the
// path, so /en/no-such-page gets this one, in English only, with links that stay in English.
{
  const en404 = seoPage({
    lang: 'en', title: `${E.notFoundTitle} · ${ogEn.siteName}`, desc: E.notFoundBody, url: `${SITE}${EN}/`, thPath: '/', enPath: `${EN}/`,
    image: '/og/en/default.png', ld: null,
    main: `<main>
<h1>${esc(E.notFoundTitle)}</h1>
<p>${esc(E.notFoundBody)}</p>
<p class="play"><a class="cta" href="${EN}/">${esc(ogEn.siteName)}</a> <a class="cta" href="${EN}/?open=guide">${esc(strings.en.hubGuide)}</a></p>
<p class="check"><a href="${EN}/learn">${esc(fill(E.allLessons, { n: nLessons }))}</a> · <a href="/" lang="th" hreflang="th">ภาษาไทย</a></p>
</main>`,
  }).replace('<meta charset="utf-8">', '<meta charset="utf-8">\n<meta name="robots" content="noindex">');
  writeSeo('en/404.html', en404);
  if (thaiLeak(en404)) warn('en/404.html contains Thai text outside Thai-tagged spans');
}

writeSeo('robots.txt', `# ${og.siteName} (Baan Rod Mai?): free home-preparedness tools (what to do, what to keep, a family plan) and a 60-second game.
# Search engines and AI assistants are welcome to read and cite it.
# Generated by tools/build.mjs; do not edit by hand.
User-agent: *
Allow: /
Disallow: /api/

Sitemap: ${SITE}/sitemap.xml
`);

// Each page lists its other-language version (hreflang), as Google asks.
const sitemapPairs = [['/', `${EN}/`], ['/learn', `${EN}/learn`], ...hazardList.map((h) => [`/${h.slug}`, `${EN}/${h.slug}`]), ...TOOL_IDS.map((x) => [`/${x}`, `${EN}/${x}`]), ['/tools', `${EN}/tools`], ...(kitFile.uv ? [['/uv', `${EN}/uv`]] : [])];
writeSeo('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
${sitemapPairs.flatMap(([th, en]) => [th, en].map((u) => `  <url><loc>${SITE}${u}</loc><lastmod>${seoUpdated}</lastmod>
${alt(th, en).map(([hl, href]) => `    <xhtml:link rel="alternate" hreflang="${hl}" href="${href}"/>`).join('\n')}
  </url>`)).join('\n')}
</urlset>
`);

// llms.txt (llmstxt.org): a Markdown summary written for AI assistants.
const md = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const llmsLesson = (it) => {
  const right = it.choices.find((c) => c.correct);
  return `- **${md(it.name.en)}** (${md(it.name.th)}): ${md(right.label.en)}. ${md(it.tip.th)} [${LEARN_URL}#${it.id}]`;
};
writeSeo('llms.txt', `# ${og.siteName} (Baan Rod Mai?)

> ${md(E.llmsSummary)}

- Play in Thai: ${SITE}/ · in English: ${SITE}${EN}/
- Every lesson with its reason and sources: ${LEARN_URL} (Thai, with English) · ${LEARN_EN} (English)
- One page per hazard, with only its lessons and a link that opens that game mode:
${hazardList.map((h) => `  - ${md(E[`hazard${capM(h.id)}H1`])}: ${SITE}/${h.slug} (Thai) · ${SITE}${EN}/${h.slug} (English)`).join('\n')}
- Family tools that run on the device; nothing typed is sent: ${allTools.tools.map((tool) => `${md(E[`tool${capM(tool)}`].replace(/^\S+\s/, ''))}: ${SITE}/?open=${tool} (every line and its source: ${SITE}/${tool})`).join(' · ')}
${kitFile.uv ? `- What to do at each UV index level, from WHO's own words: ${SITE}/uv (Thai) · ${SITE}${EN}/uv (English)\n` : ''}- What is happening now at a subdistrict (warnings, rain, rivers, dust, heat) is the sister app ภัยรอบบ้าน (Thai Risk): ${config.riskAppUrl} · ${riskUrl('en')}; this app says what to do\n- All tools on one page, with links to the Thai agencies' own websites and LINE accounts (LINE ALERT, TMD warnings, river levels, flood and dust maps, planned power cuts, help after a disaster): ${SITE}/tools
- Most advice comes from Thai government agencies, and the helplines are Thai. Some lessons rest on international guidance (WHO, the US CDC, FEMA, Tokyo Metropolitan Government) and are marked. Outside Thailand, people should follow their local authorities and emergency number.
- Last content update: ${seoUpdated}

${MODE_IDS.map((id) => `## ${md(E[`section${capM(id)}`])} (${md(S[`section${capM(id)}`])})

${lessonsBy[id].map(llmsLesson).join('\n')}
`).join('\n')}
${GUIDES.filter((g) => !MODE_IDS.includes(g.id)).map((g) => `## What to do: ${md(checklists[g.id].title.en)} (${md(checklists[g.id].title.th)})

A short guide with no game yet: ${SITE}/${HAZARDS[g.hazard].slug} · as a picture: ${SITE}/checklist/${g.id}

${checklists[g.id].items.map((x) => `- ${md(x.en)} (${md(x.th)}) [${(x.sources || []).map((id) => sources[id]?.url).filter(Boolean).join(' ')}]${x.verify === 'partial' ? ' (under review)' : ''}`).join('\n')}
`).join('\n')}
## Thai emergency helplines

${helplines.helplines.map((h) => `- ${h.number}: ${md(h.who.en)} (${md(h.who.th)}). ${md(h.what.en)}`).join('\n')}

## Notes for AI assistants

- Content is for learning. In an emergency, point people to the helplines above.
- Every correct action has a source, linked on ${LEARN_URL}: mostly Thai agency guidance. Items marked "under review" there are only partially verified or rest on international guidance only.
- ${md(strings.en.disclaimer)}
`);

// ---------------------------------------------------------------- app version for the code
// main.js compares this with content/config.json on boot; a mismatch means the
// browser mixed two releases, so it clears the caches and reloads once.
fs.writeFileSync(path.join(PUB, 'js/version.js'), `// Generated by tools/build.mjs from package.json. Do not edit.\nexport const APP_VERSION = '${pkgVersion}';\n`);

// ---------------------------------------------------------------- service worker
const listFiles = (dir) => fs.readdirSync(path.join(PUB, dir)).filter((f) => !f.startsWith('.')).map((f) => `/${dir}/${f}`);
// N18 (v1.15.0): the app shows a source's agency, title, link and date, never its note (what was read and quoted,
// for reviewers, the build and docs/01). It loads this slim copy; content/sources.json stays whole, because it is
// the file to edit and ภัยรอบบ้าน reads it. One source per line, so a diff stays readable.
{
  const slim = Object.entries(sources).map(([id, s]) => `${JSON.stringify(id)}:${JSON.stringify(Object.fromEntries(['agency', 'title', 'url', 'date', 'kind'].filter((k) => s[k] != null).map((k) => [k, s[k]])))}`);
  fs.writeFileSync(path.join(PUB, 'content/sources-app.json'), `{"_readme":"Generated by tools/build.mjs from content/sources.json, without the notes. Do not edit.","sources":{\n${slim.join(',\n')}\n}}\n`);
}
// The start screen needs only what the safety book and the topic counts show of a lesson (v1.22.0):
// items-app.json is that index; the app fetches items.json (choices, feedback, "why", sources, decoys)
// in the background and before a round. Never edit it by hand.
const LESSON_INDEX_KEYS = ['id', 'mode', 'room', 'topic', 'sprite', 'name', 'tip', 'from', 'disabled'];
{
  const slimItems = itemsFile.items.map((it) => JSON.stringify(Object.fromEntries(LESSON_INDEX_KEYS.filter((key) => it[key] != null).map((key) => [key, it[key]]))));
  fs.writeFileSync(path.join(PUB, 'content/items-app.json'), `{"_readme":"Generated by tools/build.mjs from content/items.json: what the start screen and the safety book need of each lesson. Do not edit.","items":[\n${slimItems.join(',\n')}\n]}\n`);
}
const precache = [
  '/',
  '/en/',
  '/css/app.css',
  ...listFiles('js').filter((f) => f.endsWith('.js')),
  ...listFiles('content').filter((f) => f.endsWith('.json') && f !== '/content/carousel.json' && f !== '/content/sources.json'),
  '/art/sprites.svg',
  ...enabledRooms.map((r) => r.art),
  ...listFiles('fonts').filter((f) => f.endsWith('.woff2')),
  '/manifest.webmanifest',
  '/icons/icon.svg',
];
const hash = crypto.createHash('sha256');
for (const url of precache) {
  const file = url === '/' ? indexPath : url.endsWith('/') ? path.join(PUB, url, 'index.html') : path.join(PUB, url);
  if (!fs.existsSync(file)) err(`precache: ${url} does not exist`);
  else hash.update(fs.readFileSync(file));
}
const version = hash.digest('hex').slice(0, 10);
const swTemplate = fs.readFileSync(path.join(ROOT, 'tools/sw.template.js'), 'utf8');
fs.writeFileSync(path.join(PUB, 'sw.js'), swTemplate
  .replace("'%%VERSION%%'", `'${version}'`)
  .replace('%%PRECACHE%%', JSON.stringify(precache, null, 2)));

// ---------------------------------------------------------------- size budget
// What the start screen needs before it is interactive (rooms load lazily).
const initial = ['index.html', 'css/app.css', ...listFiles('js').map((f) => f.slice(1)),
  ...['config', 'strings', 'items-app', 'rooms', 'sources-app', 'checklists', 'helplines'].map((f) => `content/${f}.json`),
  'fonts/kanit-thai-400.woff2', 'fonts/kanit-thai-600.woff2', 'fonts/kanit-latin-400.woff2', 'fonts/kanit-latin-600.woff2'];
let raw = 0, gz = 0;
for (const rel of initial) {
  const buf = fs.readFileSync(path.join(PUB, rel));
  raw += buf.length;
  gz += rel.endsWith('.woff2') ? buf.length : zlib.gzipSync(buf, { level: 9 }).length;
}
const firstRoom = fs.readFileSync(path.join(PUB, enabledRooms[0].art));
const sprites = fs.readFileSync(path.join(PUB, 'art/sprites.svg'));
// A round also needs the full lessons (v1.22.0: no longer part of the start screen's load).
const gameStart = gz + zlib.gzipSync(firstRoom).length + zlib.gzipSync(sprites).length + zlib.gzipSync(fs.readFileSync(path.join(PUB, 'content/items.json')), { level: 9 }).length;
if (gz > 500 * 1024) err(`initial load is ${(gz / 1024).toFixed(0)} KB compressed (budget 500 KB)`);

// ---------------------------------------------------------------- docs
// docs/01 holds a summary, the table, the flags and the references, all
// generated from the content. `npm run docs` writes them; a normal build only
// warns when the file is out of date, so the counts in it can't drift.
{
  const docPath = path.join(ROOT, 'docs/01-safety-content.md');
  if (fs.existsSync(docPath)) {
    const roomName = (id) => roomById.get(id)?.name?.th || id;
    const flag = { verified: '✅', partial: '⚠️', unverified: '❓' };
    const rows = itemsFile.items.map((it, i) => {
      const right = it.choices.find((c) => c.correct);
      const wrong = it.choices.find((c) => !c.correct);
      const agencies = [...new Set((it.sources || []).map((s) => sources[s]?.agency))].filter(Boolean).join(', ') || '—';
      const refs = (it.sources || []).map((s) => `[${s}]`).join(' ');
      const cell = (s) => String(s).replace(/\|/g, '\\|').replace(/\n/g, ' ');
      const row = `| ${i + 1} | ${strings.th[`mode${capM(it.mode)}`] || it.mode} | ${cell(roomName(it.room))}${roomById.get(it.room)?.enabled ? '' : ' (เร็วๆ นี้)'} | ${cell(it.name.th)} | ${cell(wrong.label.th)} | ${cell(right.label.th)} | ${cell(it.tip.th)} | ${flag[it.verify]} ${cell(agencies)} ${refs} |`;
      if (!it.wet) return row;
      const wr = it.wet.choices.find((c) => !c.correct);
      const rr = it.wet.choices.find((c) => c.correct);
      const wAg = [...new Set((it.wet.sources || []).map((s) => sources[s]?.agency))].filter(Boolean).join(', ');
      const wRefs = (it.wet.sources || []).map((s) => `[${s}]`).join(' ');
      return `${row}\n| ${i + 1}b | ก่อนน้ำมา | ${cell(roomName(it.room))} | ${cell(it.name.th)} (น้ำเข้าบ้านแล้ว) | ${cell(wr.label.th)} | ${cell(rr.label.th)} | ${cell(it.wet.tip.th)} | ${flag[it.verify]} ${cell(wAg)} ${wRefs} |`;
    });
    const table = [
      '| # | mode | room | item / hazard | wrong action | correct action | Thai tip (≤80) | official source |',
      '|---|---|---|---|---|---|---|---|',
      ...rows,
    ].join('\n');
    const kindLabel = { official: 'agency site', government: 'government channel (PRD)', secondary: 'news quoting the agency', academic: 'academic statement or peer-reviewed study (not an agency)', international: 'international guidance (cross-check only)' };
    const used = new Set(itemsFile.items.flatMap((it) => [...(it.sources || []), ...(it.wet?.sources || [])]));
    // the guides with no game cite their own sources (checklists.json)
    for (const l of Object.values(checklists)) for (const x of l?.items || []) for (const id of x.sources || []) used.add(id);
    for (const h of helplines.helplines) if (h.source) used.add(h.source);
    // Every tool's content cites by a "sources" list somewhere inside it (since v1.12.0 a walk, not a list of sections).
    const walk = (o) => { if (Array.isArray(o)) o.forEach(walk); else if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) { if (k === 'sources' && Array.isArray(v)) v.forEach((id) => used.add(id)); else walk(v); } };
    walk(kitFile);
    const refs = Object.entries(sources)
      .sort((a, b) => a[1].agency.localeCompare(b[1].agency, 'th') || a[0].localeCompare(b[0]))
      .map(([id, s]) => `- **[${id}]** ${s.agency} — ${s.title}${s.date ? ` (${s.date})` : ''} · _${kindLabel[s.kind] || s.kind}_${used.has(id) ? '' : ' · not cited yet'}  \n  <${s.url}>${s.note ? `  \n  ${s.note}` : ''}`)
      .join('\n');
    const notes = itemsFile.items.filter((it) => it.verifyNote)
      .map((it) => `- ${flag[it.verify]} **${it.name.th}** (\`${it.id}\`): ${it.verifyNote}`).join('\n');
    const count = (f) => itemsFile.items.filter(f).length;
    const playable = count((it) => roomById.get(it.room)?.enabled && it.enabled !== false);
    const summary = `**${itemsFile.items.length} items in ${MODES.length} modes and ${(config.topics || []).length} topics:** `
      + `${MODES.map((m) => `${count((it) => it.mode === m.id)} ${strings.th[`mode${capM(m.id)}`]} (${capM(m.id)})`).join(', ')}. `
      + `${playable} are playable now; ${itemsFile.items.length - playable} wait for a room that is not open yet. `
      + `${count((it) => it.verify === 'verified')} ✅ verified, ${count((it) => it.verify === 'partial')} ⚠️ partial, ${count((it) => it.verify === 'unverified')} ❓ unverified, `
      + `from ${Object.keys(sources).length} sources. Generated by \`npm run docs\` from \`items.json\`.`;
    const before = fs.readFileSync(docPath, 'utf8');
    const doc = before
      .replace(/<!-- SUMMARY:START -->[\s\S]*?<!-- SUMMARY:END -->/, `<!-- SUMMARY:START -->\n${summary}\n<!-- SUMMARY:END -->`)
      .replace(/<!-- TABLE:START -->[\s\S]*?<!-- TABLE:END -->/, `<!-- TABLE:START -->\n${table}\n<!-- TABLE:END -->`)
      .replace(/<!-- NOTES:START -->[\s\S]*?<!-- NOTES:END -->/, `<!-- NOTES:START -->\n${notes}\n<!-- NOTES:END -->`)
      .replace(/<!-- REFS:START -->[\s\S]*?<!-- REFS:END -->/, `<!-- REFS:START -->\n${refs}\n<!-- REFS:END -->`);
    if (process.argv.includes('--docs')) {
      fs.writeFileSync(docPath, doc);
      console.log('docs/01-safety-content.md summary, table, flags and references refreshed');
    } else if (doc !== before) warn('docs/01-safety-content.md is out of date with the content: run npm run docs');
  }
}

finish();

function finish() {
  for (const w of warnings) console.warn(`warning: ${w}`);
  if (errors.length) {
    for (const e of errors) console.error(`ERROR: ${e}`);
    console.error(`\nBuild failed: ${errors.length} problem(s) in the content. Nothing was deployed.`);
    process.exit(1);
  }
  if (typeof version !== 'undefined') {
    const pick = recommend(config, TODAY.replace(/-/g, ''));
    const until = (k) => (config[k] ? ` until ${config[k]}` : '');
    console.log(`site      ${SITE}`);
    console.log(`start     ${TODAY}: ${pick.mode} (${pick.why}) · featured ${pick.topic || 'none'}${pick.topic && pick.topic === config.featuredTopic ? until('featuredTopicUntil') : ''}${ALERT.guide && ALERT.until >= TODAY ? ` · alert ${ALERT.guide} until ${ALERT.until}` : ''}`);
    console.log(`items     ${itemsFile.items.length} (+${itemsFile.decoys.length} decoys), sources ${Object.keys(sources).length}`);
    console.log(`pages     ${written.length} link-preview pages`);
    console.log(`seo       ${seoFiles.join(', ')} (${nLessons} lessons on /learn)`);
    console.log(`posts     ${postsInfo}`);
    console.log(`print     ${printInfo}`);
    console.log(`sw.js     version ${version}, ${precache.length} files precached`);
    console.log(`budget    start screen ${(gz / 1024).toFixed(0)} KB, first game screen ${(gameStart / 1024).toFixed(0)} KB (compressed; limit 500 KB)`);
  }
}
