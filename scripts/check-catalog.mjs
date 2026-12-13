// Validates dist/kids-catalog.js. Offline by default; pass --online to also re-check every video (YouTube oEmbed, or a ranged request for direct mp4 files)
// (run it before releases, since videos get removed or made private): node scripts/check-catalog.mjs [--online]
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {ArabicText} from './arabic.mjs';

const source = readFileSync(new URL('../dist/kids-catalog.js', import.meta.url), 'utf8');
const catalog = vm.runInNewContext(source + '\nkidsCatalog');
const errors = [], ids = new Set(), urls = new Set();
const LANGUAGES = new Set(['Urdu', 'English', 'Arabic']);
const counts = {};

for (const [i, v] of catalog.entries()) {
  const at = `#${i + 1} ${v.id ?? '(no id)'}`;
  for (const field of ['id', 'title', 'category', 'url', 'art']) if (!String(v[field] ?? '').trim()) errors.push(`${at}: missing ${field}`);
  if (ids.has(v.id)) errors.push(`${at}: duplicate id`);
  if (urls.has(v.url)) errors.push(`${at}: duplicate url`);
  ids.add(v.id); urls.add(v.url);
  const direct = /^https:\/\/data\d*\.dawateislami\.net\/download\/[\w\/.-]+\.mp4$/.test(v.url ?? '');
  if (!direct && !/^https:\/\/www\.youtube\.com\/(watch\?v=[\w-]{11}|playlist\?list=[\w-]+)$/.test(v.url ?? '')) errors.push(`${at}: url must be a youtube watch or playlist link, or a dawateislami.net mp4`);
  if (/watch\?v=/.test(v.url ?? '') && v.url.slice(-11) !== v.id) errors.push(`${at}: id does not match the video in its url`);
  if (!['youtube', 'aurora', 'coast', 'bloom'].includes(v.art)) errors.push(`${at}: unknown art "${v.art}"`);
  if ((v.title ?? '').length > 80) errors.push(`${at}: title is longer than 80 characters`);
  for (const field of ['title', 'description']) {
    if (v[field] && ArabicText.fix(v[field]) !== v[field]) errors.push(`${at}: ${field} has a Quranic word or phrase in Latin letters; write it in Arabic script (node scripts/arabize-catalog.mjs fixes it)`);
  }
  counts[v.category] = (counts[v.category] ?? 0) + 1;
}
// Entries added since the expanded catalogue follow "Language · Channel · Series" so the app can be filtered by language later.
for (const v of catalog.filter(v => /^(Urdu|English|Arabic) · /.test(v.description ?? ''))) {
  if (!LANGUAGES.has(v.description.split(' · ')[0])) errors.push(`${v.id}: unknown language tag`);
}

// Stats power the Latest and Most watched shelves: every entry must belong to a catalogue title and be well formed.
const stats = vm.runInNewContext(readFileSync(new URL('../dist/kids-stats.js', import.meta.url), 'utf8') + '\nkidsStats');
const youtube = catalog.map(v => v.url.match(/[?&]v=([\w-]{11})/)?.[1]).filter(Boolean);
for (const [id, entry] of Object.entries(stats)) {
  if (!youtube.includes(id)) errors.push(`kids-stats.js: ${id} is not a YouTube title in the catalogue`);
  else if (!Array.isArray(entry) || !/^\d{4}-\d\d-\d\d$/.test(entry[0]) || !Number.isInteger(entry[1]) || entry[1] < 0) errors.push(`kids-stats.js: bad entry for ${id}`);
  else if (Date.parse(entry[0]) > Date.now() + 864e5) errors.push(`kids-stats.js: ${id} is dated in the future (${entry[0]})`);
}
const covered = youtube.filter(id => stats[id]).length;
if (covered < youtube.length * 0.9) errors.push(`kids-stats.js covers only ${covered} of ${youtube.length} titles; run node scripts/fetch-stats.mjs --missing`);

if (process.argv.includes('--online')) {
  const watch = catalog.filter(v => /watch\?v=|\.mp4$/.test(v.url));
  let next = 0;
  await Promise.all(Array.from({length: 8}, async () => {
    while (next < watch.length) {
      const v = watch[next++];
      try {
        const res = v.url.endsWith('.mp4')
          ? await fetch(v.url, {headers: {Range: 'bytes=0-99'}, signal: AbortSignal.timeout(20000)})
          : await fetch('https://www.youtube.com/oembed?format=json&url=' + encodeURIComponent(v.url), {signal: AbortSignal.timeout(20000)});
        if (!res.ok) errors.push(`${v.id}: YouTube answered ${res.status} (${v.title})`);
      } catch (err) { errors.push(`${v.id}: could not reach YouTube (${err.message})`); }
    }
  }));
}

if (errors.length) {
  const prefix = process.env.GITHUB_ACTIONS ? '::error file=dist/kids-catalog.js::' : '✗ ';
  console.error(errors.map(e => prefix + e).join('\n'));
  process.exit(1);
}
console.log(`Catalogue OK: ${catalog.length} titles in ${Object.keys(counts).length} categories` + (process.argv.includes('--online') ? ' (all verified online)' : ''));
console.table(counts);
