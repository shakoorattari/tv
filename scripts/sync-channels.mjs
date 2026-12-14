// Imports new uploads from the channels admins subscribed to in the admin panel (Firestore catalog/channels)
// into catalog/feed, which every device layers onto the bundled catalogue (dist/catalog.js).
// Run hourly by .github/workflows/channels.yml. It reads each channel's public uploads feed (no API quota) and
// checks each new video can be embedded (YouTube oEmbed). Titles are stored exactly as the channel wrote them.
// On the first run, when catalog/channels does not exist yet, it is created from scripts/catalog-sources.json.
//   FIREBASE_SERVICE_ACCOUNT='<json>' node scripts/sync-channels.mjs [--dry]
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import vm from 'node:vm';
import {serviceAccount} from './google-auth.mjs';
import {firestore} from './firestore.mjs';

export const FEED_MAX = 1500;
const sources = JSON.parse(readFileSync(new URL('./catalog-sources.json', import.meta.url), 'utf8'));
// Kid safety: always skipped, whatever an admin configures (lectures, live streams, promos and the like).
const always = new RegExp(sources.alwaysExclude, 'i');
const decodeXml = s => s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");

export function defaultChannels() {
  return sources.channels.map(c => ({id: c.channelId, title: c.name, category: c.category, language: c.language || 'auto',
    include: c.include || '', exclude: c.exclude || '', enabled: true}));
}

export function parseFeed(xml) {
  return [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].map(([, entry]) => ({
    id: entry.match(/<yt:videoId>([\w-]{11})<\/yt:videoId>/)?.[1],
    title: decodeXml(entry.match(/<title>([\s\S]*?)<\/title>/)?.[1] ?? '').trim(),
    published: entry.match(/<published>([^<]+)<\/published>/)?.[1] || '',
  })).filter(v => v.id && v.title);
}

// Admins type plain keywords separated by commas; "a, b" matches either word or phrase.
const keywords = text => String(text || '').split(',').map(s => s.trim()).filter(Boolean)
  .map(s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
const matcher = text => { const k = keywords(text); return k.length ? new RegExp(k.join('|'), 'iu') : null; };

export function accept(channel, video) {
  if (always.test(video.title)) return false;
  const exclude = matcher(channel.exclude), include = matcher(channel.include);
  if (exclude && exclude.test(video.title)) return false;
  if (include && !include.test(video.title)) return false;
  return true;
}

export function entry(channel, video) {
  const language = !channel.language || channel.language === 'auto' ? (/[؀-ۿ]/.test(video.title) ? 'Arabic' : 'English') : channel.language;
  return {id: video.id, title: video.title, description: [language, channel.title].filter(Boolean).join(' · '),
    category: channel.category, url: 'https://www.youtube.com/watch?v=' + video.id, art: 'youtube',
    published: video.published.slice(0, 10), channelId: channel.id};
}

// New videos first, then the ones already imported; a channel's videos follow its current category.
export function merge(previous, added, channels) {
  const byChannel = new Map(channels.map(c => [c.id, c]));
  const seen = new Set(), out = [];
  for (const v of [...added, ...previous]) {
    if (!v?.id || seen.has(v.id)) continue;
    seen.add(v.id);
    const channel = byChannel.get(v.channelId);
    out.push(channel?.category ? {...v, category: channel.category} : v);
  }
  return out.sort((a, b) => String(b.published).localeCompare(String(a.published))).slice(0, FEED_MAX);
}

async function main() {
  const dry = process.argv.includes('--dry');
  const account = serviceAccount();
  const db = account && await firestore(account);
  let channels = db ? (await db.get('catalog/channels'))?.items : null;
  if (!Array.isArray(channels)) {
    channels = defaultChannels();
    if (db && !dry) { await db.set('catalog/channels', {items: channels}); console.log(`Created catalog/channels with ${channels.length} default channels.`); }
  }
  const feedDoc = db ? await db.get('catalog/feed') : null;
  let previous = [];
  try { previous = JSON.parse(feedDoc?.json || '{}').videos || []; } catch {}
  const bundled = new Set(vm.runInNewContext(readFileSync(new URL('../dist/kids-catalog.js', import.meta.url), 'utf8') + '\nkidsCatalog').map(v => v.id));
  const known = new Set([...bundled, ...previous.map(v => v.id)]);

  const added = [], status = {};
  for (const channel of channels.filter(c => c && /^UC[\w-]{22}$/.test(c.id || '') && c.enabled !== false)) {
    const state = {checkedAt: new Date().toISOString(), added: 0};
    try {
      const res = await fetch('https://www.youtube.com/feeds/videos.xml?channel_id=' + channel.id, {signal: AbortSignal.timeout(20000)});
      if (!res.ok) throw Error('feed answered HTTP ' + res.status);
      for (const video of parseFeed(await res.text())) {
        if (known.has(video.id) || !accept(channel, video)) continue;
        const check = await fetch('https://www.youtube.com/oembed?format=json&url=' + encodeURIComponent('https://www.youtube.com/watch?v=' + video.id),
          {signal: AbortSignal.timeout(15000)}).catch(() => null);
        if (!check?.ok) continue; // private, removed or not embeddable
        known.add(video.id);
        added.push(entry(channel, video));
        state.added++;
      }
    } catch (error) {
      state.error = error.message;
    }
    status[channel.id] = state;
    console.log(`${channel.title}: ${state.error ? 'error, ' + state.error : state.added + ' new'}`);
  }
  const videos = merge(previous.filter(v => !bundled.has(v.id)), added, channels);
  if (dry || !db) { console.log(`Would publish ${videos.length} imported video(s), ${added.length} new.`); return; }
  await db.set('catalog/feed', {json: JSON.stringify({videos, status}), updatedAt: new Date().toISOString()});
  console.log(`Published ${videos.length} imported video(s), ${added.length} new.`);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) await main();
