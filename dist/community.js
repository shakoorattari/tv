'use strict';
// Announcements, events and live YouTube channels shown on Discover, plus the admin panel that edits them.
// Who counts as an admin is decided in firebase.js and enforced by firestore.rules; this file only draws.
const Community = (() => {
  const CACHE = 'strand.community.v1', STATUS = 'strand.live.v1';
  const LIVE_EVERY = 10 * 60_000, RETRY = 60_000;
  const NAMES = {announcements: 'announcement', events: 'event', live: 'live channel'};
  const read = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } };
  const write = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch {} };
  const list = value => Array.isArray(value) ? value.filter(item => item && typeof item === 'object') : [];
  const clean = value => ({announcements: list(value?.announcements), events: list(value?.events), live: list(value?.live)});

  let data = clean(window.STRAND_FIREBASE ? read(CACHE, null) : null);
  let status = read(STATUS, {});
  let cloud = null, admin = false, chat = [], errors = {};
  const checking = new Set();

  const when = value => {
    const date = new Date(value);
    return value && !isNaN(date) ? date.toLocaleString(undefined, {dateStyle: 'medium', timeStyle: 'short'}) : '';
  };
  const link = value => { try { const url = new URL(value); return url.protocol === 'https:' ? url.href : ''; } catch { return ''; } };
  const lines = text => esc(text).replace(/\n/g, '<br>');
  const thumbnail = videoId => 'https://i.ytimg.com/vi/' + videoId + '/hqdefault.jpg';
  const onAir = () => data.live.filter(channel => status[channel.id]?.videoId);

  // Discover

  function homeHtml() {
    const live = onAir().map(channel => {
      const now = status[channel.id];
      return '<button class="card" data-live="' + esc(channel.id) + '"><div class="thumb"><img alt="" loading="lazy" referrerpolicy="no-referrer" src="' +
        esc(thumbnail(now.videoId)) + '"><span class="live-tag">● LIVE</span></div><strong>' + esc(channel.title) + '</strong><small>' + esc(now.title) + '</small></button>';
    }).join('');
    const announcements = data.announcements.map(item => '<article class="notice" tabindex="0"><strong>' + esc(item.title) + '</strong><p>' +
      lines(item.body) + '</p><small>' + esc(when(item.updatedAt)) + '</small></article>').join('');
    const events = [...data.events].sort((a, b) => String(a.when).localeCompare(String(b.when))).map(item => {
      const url = link(item.url);
      return '<article class="notice" tabindex="0"><strong>' + esc(item.title) + '</strong><small class="notice-when">' +
        esc([when(item.when), item.where].filter(Boolean).join(' · ')) + '</small><p>' + lines(item.details) + '</p>' +
        (url ? '<a class="button" href="' + esc(url) + '" target="_blank" rel="noopener noreferrer">More details ↗</a>' : '') + '</article>';
    }).join('');
    const section = (title, cls, items) => items ? '<section class="community"><div class="bar"><h2>' + title + '</h2></div><div class="' + cls + '">' + items + '</div></section>' : '';
    return section('Live now', 'live-row', live) + section('Announcements', 'notices', announcements) + section('Events', 'notices', events);
  }

  const home = () => '<div id="community-home">' + homeHtml() + '</div>';

  function watch(id) {
    const channel = data.live.find(item => item.id === id), now = status[id];
    if (!channel || !now?.videoId) return;
    const item = {id: 'live:' + now.videoId, live: true, title: now.title || channel.title, description: channel.title + ' · Live',
      poster: thumbnail(now.videoId), url: 'https://www.youtube.com/watch?v=' + now.videoId, videoId: now.videoId};
    StrandPlayer.open({askParent: () => Care.ask({show, modal}, 'Time’s up for today. Ask a parent to enter the PIN for more time.'),
      index: 0, label: 'Live now', items: [item], all: [item],
      onClose: () => document.querySelector('[data-live="' + CSS.escape(id) + '"]')?.focus({preventScroll: true})});
  }

  // Live detection. A check costs 3 YouTube API units per channel, so results are kept for ten minutes.

  async function findLive(channel) {
    const uploads = 'UU' + channel.id.slice(2), streams = 'UULV' + channel.id.slice(2);
    const ids = playlistId => ChannelFeeds.api('playlistItems', {part: 'contentDetails', playlistId, maxResults: 50})
      .then(items => items.map(item => item.contentDetails?.videoId));
    // The live-streams playlist finds long-running streams that have dropped out of the latest uploads.
    // It is not a documented YouTube feature, so the uploads list and the pinned link back it up.
    const results = await Promise.allSettled([ids(streams), ids(uploads)]);
    const [live, recent] = results.map(result => result.value || []);
    if (!channel.videoId && results.every(result => result.status === 'rejected')) throw results[1].reason;
    const candidates = [...new Set([channel.videoId, ...live.slice(0, 30), ...recent.slice(0, 19)].filter(Boolean))].slice(0, 50);
    if (!candidates.length) return null;
    const videos = await ChannelFeeds.api('videos', {part: 'snippet', id: candidates.join(',')});
    const found = candidates.map(id => videos.find(video => video.id === id)).find(video => video?.snippet?.liveBroadcastContent === 'live');
    return found ? {videoId: found.id, title: found.snippet.title} : null;
  }

  async function check(force = false) {
    const page = location.hash.slice(1);
    if (document.hidden || !navigator.onLine || !window.STRAND_YOUTUBE_API_KEY || !['', 'home', 'admin'].includes(page)) return;
    await Promise.all(data.live.map(async channel => {
      const saved = status[channel.id];
      const key = channel.id + '|' + (channel.videoId || '');
      if (checking.has(key) || (!force && saved?.key === key && Date.now() < saved.next)) return;
      checking.add(key);
      try {
        status[channel.id] = {...await findLive(channel), key, next: Date.now() + LIVE_EVERY};
      } catch {
        status[channel.id] = {...saved, key, error: true, next: Date.now() + RETRY};
      } finally {
        checking.delete(key);
      }
      write(STATUS, status);
      paint();
    }));
  }

  // Admin panel

  const liveLabel = channel => {
    if (!window.STRAND_YOUTUBE_API_KEY) return 'Live status needs the YouTube API key';
    const now = status[channel.id];
    return !now ? 'Checking…' : now.videoId ? '● Live now' : now.error ? 'Couldn’t check YouTube' : 'Not live';
  };

  function rows(kind) {
    const detail = {announcements: item => when(item.updatedAt), events: item => when(item.when), live: liveLabel}[kind];
    return data[kind].map(item => '<div class="row"><span>' + esc(item.title) + '<small class="row-detail">' + esc(detail(item)) + '</small></span>' +
      '<button data-admin="edit" data-kind="' + kind + '" data-id="' + esc(item.id) + '" aria-label="Edit ' + esc(item.title) + '">Edit</button>' +
      '<button data-admin="remove" data-kind="' + kind + '" data-id="' + esc(item.id) + '" aria-label="Remove ' + esc(item.title) + '">Remove</button></div>').join('') ||
      '<p class="muted">Nothing added yet.</p>';
  }

  function messages() {
    return chat.map(message => '<li' + (message.mine ? ' class="mine"' : '') + '><small>' + esc(message.name || message.email) + ' · ' +
      esc(when(message.createdAt)) + '</small><span>' + lines(message.text) + '</span></li>').join('') || '<li class="muted">No messages yet.</li>';
  }

  // Repaints only what changed, so focus and a half-typed chat message survive live updates.
  function paint() {
    const target = document.getElementById('community-home');
    const focused = document.activeElement?.dataset;
    const restore = focused && (focused.live ? '[data-live="' + CSS.escape(focused.live) + '"]' :
      focused.admin ? '[data-admin="' + focused.admin + '"][data-kind="' + focused.kind + '"]' + (focused.id ? '[data-id="' + CSS.escape(focused.id) + '"]' : '') : '');
    const set = (element, html) => {
      if (!element || element.dataset.content === html) return false;
      element.innerHTML = html;
      element.dataset.content = html;
      return true;
    };
    let changed = set(target, homeHtml());
    if (document.getElementById('admin-page')) {
      for (const kind of Object.keys(NAMES)) changed = set(document.getElementById('admin-' + kind), rows(kind)) || changed;
      const log = document.getElementById('chat-log');
      if (set(log, messages())) log.scrollTop = log.scrollHeight;
      const problem = Object.values(errors).find(Boolean) || '', box = document.getElementById('admin-error');
      if (box.textContent !== problem) box.textContent = problem;
    }
    if (changed && restore && (!document.activeElement?.isConnected || document.activeElement === document.body)) document.querySelector(restore)?.focus({preventScroll: true});
  }

  function adminPage(main) {
    if (!document.getElementById('admin-page')) {
      const section = (kind, title, add, hint) => '<div class="bar"><h2>' + title + '</h2><button data-admin="edit" data-kind="' + kind + '">' + add + '</button></div>' +
        '<p class="muted">' + hint + '</p><div id="admin-' + kind + '"></div>';
      main.innerHTML = '<div id="admin-page"><section class="page"><div class="eyebrow">Admins only</div><h1>Admin panel</h1></section>' +
        '<p class="err" id="admin-error" role="alert"></p><div class="admin-layout"><div>' +
        section('announcements', 'Announcements', 'Add announcement', 'Everyone sees these on Discover.') +
        section('events', 'Events', 'Add event', 'Date, place and details, shown on Discover.') +
        section('live', 'Live channels', 'Add channel', 'A channel appears under Live now on Discover while it is streaming. Status refreshes every 10 minutes. Some broadcasters stream from a separate channel: for Madani Channel add @MadaniChannelUrduLive, not the main channel.') +
        '</div><aside class="admin-chat" aria-labelledby="chat-heading"><h2 id="chat-heading">Admin chat</h2><p class="muted">Tell the other admins what you changed. Only admins can read this.</p>' +
        '<ol id="chat-log" tabindex="0" aria-live="polite"></ol><form id="chat-form"><input name="text" maxlength="500" required autocomplete="off" aria-label="Message" placeholder="I changed…"><button class="primary">Send</button></form></aside></div></div>';
    }
    paint();
    check();
  }

  function sendChat(form) {
    const input = form.elements.text, text = input.value.trim();
    if (!text || !cloud || !admin) return;
    input.value = '';
    cloud.sendChat(text).catch(() => {
      if (!input.value) input.value = text;
      notice('Couldn’t send the message. Check the connection and try again.');
    });
  }

  async function save(kind, mutate) {
    if (!cloud || !admin) throw Error('Admin access is required.');
    if (!navigator.onLine) throw Error('Connect to the internet to save changes.');
    try {
      await cloud.saveCommunity(kind, mutate);
    } catch (err) {
      throw err.code === 'permission-denied' ? Error('Firebase refused the change. Publish the latest firestore.rules.') : err;
    }
  }

  function edit(kind, id) {
    const item = data[kind].find(entry => entry.id === id);
    const input = (name, label, value, attributes = '') => '<label>' + label + '<input name="' + name + '" value="' + esc(value) + '" ' + attributes + '></label>';
    const area = (name, label, value) => '<label>' + label + '<textarea name="' + name + '" rows="5" maxlength="2000">' + esc(value) + '</textarea></label>';
    const fields = kind === 'announcements' ? input('title', 'Title', item?.title, 'required maxlength="120"') + area('body', 'Message', item?.body) :
      kind === 'events' ? input('title', 'Event name', item?.title, 'required maxlength="120"') + input('when', 'Date and time', item?.when, 'type="datetime-local" required') +
        input('where', 'Place', item?.where, 'maxlength="160"') + area('details', 'Details', item?.details) +
        input('url', 'Link (optional)', item?.url, 'type="url" maxlength="500"') :
      (item ? '<p><strong>' + esc(item.title) + '</strong></p>' : input('channel', 'Channel URL, @handle or ID', '', 'required')) +
        input('video', 'Live video link (optional)', item?.videoId ? 'https://www.youtube.com/watch?v=' + item.videoId : '', 'type="url"') +
        '<p class="muted">For a round-the-clock stream, paste its link so it is always checked.</p>';
    show((item ? 'Edit ' : 'Add ') + NAMES[kind], '<form>' + fields + '<button class="primary">Save</button><p class="err" role="alert"></p></form>');
    submit(async values => {
      for (const key in values) values[key] = values[key].trim();
      const next = {id: item?.id || crypto.randomUUID()};
      if (kind === 'live') {
        const videoId = values.video ? youtubeVideoId(values.video) : '';
        if (values.video && !videoId) throw Error('Enter a YouTube video link.');
        const channel = item || await ChannelFeeds.resolve(values.channel);
        Object.assign(next, {id: channel.id, title: channel.title, videoId});
      } else {
        if (!values.title) throw Error('Enter a title.');
        if (values.url && !link(values.url)) throw Error('Enter an HTTPS link.');
        Object.assign(next, values, {updatedAt: new Date().toISOString()});
      }
      await save(kind, items => {
        const index = items.findIndex(entry => entry.id === next.id);
        if (item && index < 0) throw Error('Another admin removed this.');
        if (!item && index >= 0) throw Error('This channel is already added.');
        if (item) items[index] = next;
        else if (items.length >= 50) throw Error('Remove an old entry first. The limit is 50.');
        else items.unshift(next);
      });
      if (kind === 'live') delete status[next.id];
    });
  }

  function remove(kind, id) {
    const item = data[kind].find(entry => entry.id === id);
    if (!item) return;
    show('Remove ' + NAMES[kind], '<form><p>Remove “' + esc(item.title) + '”?</p><div class="actions"><button>Remove</button></div><p class="err" role="alert"></p></form>');
    submit(() => save(kind, items => {
      const index = items.findIndex(entry => entry.id === id);
      if (index >= 0) items.splice(index, 1);
    }));
  }

  const action = ({admin: verb, kind, id}) => verb === 'remove' ? remove(kind, id) : edit(kind, id);

  // Updates from Firebase

  function connect(service) { cloud = service; }
  function update(next) {
    data = clean(next);
    write(CACHE, data);
    paint();
    check();
  }
  function setAdmin(value) {
    admin = value;
    if (!admin) { chat = []; errors = {}; }
  }
  function setChat(next) { chat = next; errors.chat = ''; paint(); }
  function fail(source, message) { errors[source] = message; paint(); }

  setInterval(check, RETRY);
  window.addEventListener('online', () => check());
  document.addEventListener('visibilitychange', () => check());
  window.addEventListener('hashchange', () => check());

  return {home, watch, check, adminPage, action, sendChat, connect, update, setAdmin, setChat, fail};
})();
