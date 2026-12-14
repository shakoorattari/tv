// Checks which channels in Firestore community/live are streaming and writes the answer to community/liveStatus,
// which every device reads. Run every ten minutes by .github/workflows/live.yml, so viewers' devices never call
// the YouTube API themselves and the daily quota stays small (two units per channel per run).
// Uses only documented sources: each channel's uploads playlist and public feeds, and the Data API videos.list.
//   FIREBASE_SERVICE_ACCOUNT='<json>' YOUTUBE_API_KEY=… node scripts/check-live.mjs [--dry]
import {pathToFileURL} from 'node:url';
import {accessToken, serviceAccount} from './google-auth.mjs';

// Turns a Firestore REST value into plain JSON.
export function decode(value) {
  if (!value || typeof value !== 'object') return null;
  if ('stringValue' in value) return value.stringValue;
  if ('integerValue' in value) return Number(value.integerValue);
  if ('doubleValue' in value) return value.doubleValue;
  if ('booleanValue' in value) return value.booleanValue;
  if ('nullValue' in value) return null;
  if ('timestampValue' in value) return value.timestampValue;
  if ('arrayValue' in value) return (value.arrayValue.values || []).map(decode);
  if ('mapValue' in value) return Object.fromEntries(Object.entries(value.mapValue.fields || {}).map(([k, v]) => [k, decode(v)]));
  return null;
}

// The first candidate YouTube reports as live, in the order given (a pinned video first).
export function pickLive(candidates, videos) {
  const byId = new Map(videos.map(video => [video.id, video]));
  const found = candidates.map(id => byId.get(id)).find(video => video?.snippet?.liveBroadcastContent === 'live');
  return found ? {videoId: found.id, title: found.snippet.title} : null;
}

export function feedIds(xml) {
  return [...xml.matchAll(/<yt:videoId>([\w-]{11})<\/yt:videoId>/g)].map(match => match[1]);
}

// The videos that could be the current stream. YouTube's channel feed is sometimes empty for a channel that is
// streaming, so the uploads playlist is read too, through the API and through its feed.
export async function findCandidates(channel, {key, referer = '', request = fetch}) {
  const uploads = 'UU' + channel.id.slice(2);
  const get = async (url, headers = {}) => {
    const res = await request(url, {headers, signal: AbortSignal.timeout(15000)});
    if (!res.ok) throw Error('YouTube answered HTTP ' + res.status);
    return res;
  };
  const feed = async query => feedIds(await (await get('https://www.youtube.com/feeds/videos.xml?' + query)).text());
  const playlist = async () => {
    const query = new URLSearchParams({part: 'contentDetails', playlistId: uploads, maxResults: '50', key});
    const res = await get('https://www.googleapis.com/youtube/v3/playlistItems?' + query, referer ? {referer} : {});
    return ((await res.json()).items || []).map(item => item.contentDetails?.videoId);
  };
  const results = await Promise.allSettled([playlist(), feed('playlist_id=' + uploads), feed('channel_id=' + channel.id)]);
  const pinned = /^[\w-]{11}$/.test(channel.videoId || '') ? channel.videoId : '';
  const ids = [...new Set([pinned, ...results.flatMap(result => result.value || [])].filter(Boolean))].slice(0, 50);
  // With nothing to look at and a source that failed, "not live" would be a guess.
  const failure = results.find(result => result.status === 'rejected');
  if (!ids.length && failure) throw failure.reason;
  return ids;
}

async function main() {
  const dry = process.argv.includes('--dry');
  const key = process.env.YOUTUBE_API_KEY;
  const referer = process.env.YOUTUBE_API_REFERER || '';
  const account = serviceAccount();
  if (!account) { console.log('FIREBASE_SERVICE_ACCOUNT is not set; nothing to check.'); return; }
  if (!key) { console.log('YOUTUBE_API_KEY is not set; nothing to check.'); return; }
  const token = await accessToken(account, 'https://www.googleapis.com/auth/datastore');
  const base = `https://firestore.googleapis.com/v1/projects/${account.project_id}/databases/(default)/documents/community/`;
  const auth = {authorization: 'Bearer ' + token};

  const res = await fetch(base + 'live', {headers: auth});
  if (res.status === 404) { console.log('No live channels yet.'); return; }
  if (!res.ok) throw Error('Reading community/live failed: HTTP ' + res.status);
  const channels = (decode({mapValue: {fields: (await res.json()).fields || {}}}).items || [])
    .filter(channel => /^UC[\w-]{22}$/.test(channel?.id || ''));

  const status = {};
  for (const channel of channels) {
    try {
      const candidates = await findCandidates(channel, {key, referer});
      if (!candidates.length) { status[channel.id] = {videoId: '', title: ''}; continue; }
      const query = new URLSearchParams({part: 'snippet', id: candidates.join(','), key});
      const api = await fetch('https://www.googleapis.com/youtube/v3/videos?' + query, {headers: referer ? {referer} : {}, signal: AbortSignal.timeout(15000)});
      if (!api.ok) throw Error('YouTube answered HTTP ' + api.status);
      const live = pickLive(candidates, (await api.json()).items || []);
      status[channel.id] = live || {videoId: '', title: ''};
      console.log(`${channel.title || channel.id}: ${live ? 'LIVE ' + live.videoId : 'not live'}`);
    } catch (error) {
      status[channel.id] = {error: true};
      console.error(`${channel.title || channel.id}: ${error.message}`);
    }
  }
  if (dry) { console.log(JSON.stringify(status, null, 2)); return; }
  const write = await fetch(base + 'liveStatus', {
    method: 'PATCH', headers: {...auth, 'content-type': 'application/json'},
    body: JSON.stringify({fields: {json: {stringValue: JSON.stringify(status)}, updatedAt: {timestampValue: new Date().toISOString()}}}),
  });
  if (!write.ok) throw Error('Writing community/liveStatus failed: HTTP ' + write.status + ' ' + (await write.text()).slice(0, 300));
  console.log(`Published live status for ${channels.length} channel(s).`);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) await main();
