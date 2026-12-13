// Records each YouTube title's publish date and view count in dist/kids-stats.js, which drives the
// Latest and Most watched shelves. Stats live apart from the catalogue because device libraries keep
// their stored copy of a title, so a field added to the catalogue would never reach them.
//   node scripts/fetch-stats.mjs            refresh every title
//   node scripts/fetch-stats.mjs --missing  only titles without stats yet (what sync-catalog adds)
//   --slow            two lookups at a time with a pause between them (what the scheduled job uses)
//   --budget=<mins>   stop starting new lookups after this long; whatever was fetched is still saved
// A run that YouTube throttles ends early and keeps the previous numbers for the titles it did not reach.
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

const flag = name => process.argv.find(a => a.startsWith('--' + name + '='))?.split('=')[1];
const slow = process.argv.includes('--slow');
const deadline = flag('budget') ? Date.now() + Number(flag('budget')) * 60000 : Infinity;
const BACKOFF = Number(process.env.STATS_BACKOFF_MS) || 30000;
const GIVE_UP_AFTER = 5; // titles in a row that YouTube refused even after retrying: it is throttling us, stop
const sleep = ms => new Promise(r => setTimeout(r, ms));

let done = 0, failed = 0, fresh = 0, refused = 0, stopped = '';
// Shuffled so that runs which end early do not always miss the same titles.
const queue = [...ids].sort(() => Math.random() - 0.5);
await Promise.all(Array.from({length: slow ? 2 : 6}, async () => {
  while (queue.length && !stopped) {
    if (Date.now() > deadline) { stopped = 'time budget used up'; break; }
    const id = queue.shift();
    for (let attempt = 1; ; attempt++) {
      try { stats[id] = await lookup(id); fresh++; refused = 0; break; }
      catch (err) {
        // YouTube answers 429 when asked too fast: wait and try again before giving up on a title.
        if (err.message === 'HTTP 429' && attempt < 4) { await sleep(BACKOFF * attempt); continue; }
        failed++; console.error(`${id}: ${err.message}`);
        if (err.message === 'HTTP 429' && ++refused >= GIVE_UP_AFTER) stopped = 'YouTube is throttling this connection';
        break;
      }
    }
    if (++done % 50 === 0) console.log(`${done}/${ids.length}`);
    if (slow) await sleep(Number(process.env.STATS_PAUSE_MS ?? 1500));
  }
}));
if (stopped) console.warn(`Stopped early (${stopped}) after ${done} of ${ids.length} titles; the rest keep their previous stats.`);

const sorted = Object.fromEntries(Object.entries(stats).sort(([a], [b]) => a.localeCompare(b)));
writeFileSync(dist('kids-stats.js'), `// Publish date and view count per YouTube video ID: [YYYY-MM-DD, views]. Written by scripts/fetch-stats.mjs.
const kidsStats = ${JSON.stringify(sorted)};
`);
console.log(`Stats for ${Object.keys(sorted).length} titles: ${fresh} refreshed, ${failed} lookups failed.`);
