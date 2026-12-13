// Records each YouTube title's publish date and view count in dist/kids-stats.js, which drives the
// Latest and Most watched shelves. Stats live apart from the catalogue because device libraries keep
// their stored copy of a title, so a field added to the catalogue would never reach them.
//   node scripts/fetch-stats.mjs            refresh every title
//   node scripts/fetch-stats.mjs --missing  only titles without stats yet (what sync-catalog adds)
import {readFileSync, writeFileSync, existsSync} from 'node:fs';
import vm from 'node:vm';

const dist = name => new URL('../dist/' + name, import.meta.url);
const catalog = vm.runInNewContext(readFileSync(dist('kids-catalog.js'), 'utf8') + '\nkidsCatalog');
const previous = existsSync(dist('kids-stats.js')) ? vm.runInNewContext(readFileSync(dist('kids-stats.js'), 'utf8') + '\nkidsStats') : {};
const stats = {...previous};
const ids = catalog.map(v => v.url.match(/[?&]v=([\w-]{11})/)?.[1]).filter(Boolean)
  .filter(id => !process.argv.includes('--missing') || !stats[id]);

const months = {Jan: 1, Feb: 2, Mar: 3, Apr: 4, May: 5, Jun: 6, Jul: 7, Aug: 8, Sep: 9, Oct: 10, Nov: 11, Dec: 12};
const isoDate = text => {
  const m = text?.match(/^([A-Z][a-z]{2}) (\d{1,2}), (\d{4})$/);
  return m && months[m[1]] ? `${m[3]}-${String(months[m[1]]).padStart(2, '0')}-${m[2].padStart(2, '0')}` : null;
};

async function lookup(id) {
  const res = await fetch('https://www.youtube.com/watch?v=' + id, {
    headers: {'accept-language': 'en-US,en', 'user-agent': 'Mozilla/5.0', cookie: 'CONSENT=YES+1; SOCS=CAI'},
    signal: AbortSignal.timeout(30000),
  });
  if (!res.ok) throw Error('HTTP ' + res.status);
  const html = await res.text();
  const date = isoDate(html.match(/"dateText":\{"simpleText":"([^"]+)"/)?.[1]);
  const views = Number(html.match(/"originalViewCount":"(\d+)"/)?.[1]);
  if (!date || !Number.isFinite(views)) throw Error('date or views not found');
  return [date, views];
}

let done = 0, failed = 0;
const queue = [...ids];
await Promise.all(Array.from({length: process.argv.includes('--slow') ? 2 : 6}, async () => {
  while (queue.length) {
    const id = queue.shift();
    for (let attempt = 1; ; attempt++) {
      try { stats[id] = await lookup(id); break; }
      catch (err) {
        // YouTube answers 429 when asked too fast: wait and try again before giving up on a title.
        if (err.message === 'HTTP 429' && attempt < 4) { await new Promise(r => setTimeout(r, 30000 * attempt)); continue; }
        failed++; console.error(`${id}: ${err.message}`); break;
      }
    }
    if (++done % 50 === 0) console.log(`${done}/${ids.length}`);
  }
}));

const sorted = Object.fromEntries(Object.entries(stats).sort(([a], [b]) => a.localeCompare(b)));
writeFileSync(dist('kids-stats.js'), `// Publish date and view count per YouTube video ID: [YYYY-MM-DD, views]. Written by scripts/fetch-stats.mjs.
const kidsStats = ${JSON.stringify(sorted)};
`);
console.log(`Stats for ${Object.keys(sorted).length} titles (${failed} lookups failed).`);
