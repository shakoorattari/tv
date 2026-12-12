// Adds newly published videos from the channels in scripts/catalog-sources.json to dist/kids-catalog.js.
// Dry run by default: node scripts/sync-catalog.mjs          (lists what would be added)
//                     node scripts/sync-catalog.mjs --write  (verifies each video on YouTube, then appends it)
import {readFileSync, writeFileSync} from 'node:fs';
import vm from 'node:vm';
import {ArabicText} from './arabic.mjs';

const catalogPath = new URL('../dist/kids-catalog.js', import.meta.url);
const sources = JSON.parse(readFileSync(new URL('./catalog-sources.json', import.meta.url), 'utf8'));
const source = readFileSync(catalogPath, 'utf8');
const header = source.match(/^(?:\/\/[^\n]*\n)+/)[0];
const catalog = vm.runInNewContext(source + '\nkidsCatalog');
const known = new Set(catalog.map(v => v.id));
const always = new RegExp(sources.alwaysExclude, 'i');
const boilerplate = /^(kids madani channel|hamza cartoon world|happy planet|kids videos?|kids land|islamic cartoon|3d animation|english|ghulam rasool cartoon series|kaneez fatima cartoon series|new episode)$|subtitle|new ep|^\s*$|^20\d\d$/i;
const decode = s => s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");

function tidy(full) {
  const parts = full.split(/\s*\|\|?\s*/).map(s => s.trim()).filter(Boolean);
  const keep = parts.filter(p => !boilerplate.test(p));
  const [first = parts[0] ?? full, second = ''] = keep.length ? keep : parts;
  return {title: first.length > 70 ? first.slice(0, 67).trimEnd() + '…' : first, series: second.slice(0, 90)};
}

const added = [];
for (const channel of sources.channels) {
  const res = await fetch('https://www.youtube.com/feeds/videos.xml?channel_id=' + channel.channelId, {signal: AbortSignal.timeout(20000)});
  if (!res.ok) { console.error(`${channel.name}: feed answered ${res.status}, skipped`); continue; }
  const xml = await res.text();
  for (const [, entry] of xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)) {
    const id = entry.match(/<yt:videoId>([\w-]{11})<\/yt:videoId>/)?.[1];
    const full = decode(entry.match(/<title>([\s\S]*?)<\/title>/)?.[1] ?? '');
    if (!id || known.has(id) || always.test(full)) continue;
    if (channel.exclude && new RegExp(channel.exclude, 'i').test(full)) continue;
    if (channel.include && !new RegExp(channel.include, 'iu').test(full)) continue;
    const language = channel.language === 'auto' ? (/[؀-ۿ]/.test(full) ? 'Arabic' : 'English') : channel.language;
    const {title, series} = tidy(full);
    // Quranic words and phrases go in Arabic script, never romanised (see dist/arabic.js).
    added.push({id, title: ArabicText.fix(title), description: ArabicText.fix([language, channel.name, series].filter(Boolean).join(' · ')), category: channel.category, art: 'youtube', url: 'https://www.youtube.com/watch?v=' + id});
    known.add(id);
  }
}

if (!process.argv.includes('--write')) {
  console.log(`${added.length} new title(s) would be added:`);
  for (const v of added) console.log(`  [${v.category}] ${v.title}  (${v.id})`);
  process.exit(0);
}
const verified = [];
for (const v of added) {
  const res = await fetch('https://www.youtube.com/oembed?format=json&url=' + encodeURIComponent(v.url), {signal: AbortSignal.timeout(20000)}).catch(() => null);
  if (res?.ok) verified.push(v); else console.error(`skipped ${v.id}: not embeddable or unavailable (${v.title})`);
}
if (verified.length) writeFileSync(catalogPath, header + 'const kidsCatalog = ' + JSON.stringify([...catalog, ...verified], null, 2) + ';\n');
console.log(`Added ${verified.length} verified title(s); catalogue now has ${catalog.length + verified.length}.`);
