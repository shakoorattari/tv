'use strict';
// Announcements, events and live YouTube channels shown on Discover, plus the admin panel that edits them.
// Who counts as an admin is decided in firebase.js and enforced by firestore.rules; this file only draws.
const Community = (() => {
  const CACHE = 'strand.community.v1', STATUS = 'strand.live.v2', PAST = 864e5, SEEN = 'strand.chat.seen';
  const NAMES = {announcements: 'announcement', events: 'event', live: 'live channel'};
  const read = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } };
  const write = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch {} };
  const list = value => Array.isArray(value) ? value.filter(item => item && typeof item === 'object') : [];
  const clean = value => ({announcements: list(value?.announcements), events: list(value?.events), live: list(value?.live)});

  let data = clean(window.STRAND_FIREBASE ? read(CACHE, null) : null);
  // Live status comes from the scheduled check (scripts/check-live.mjs) through Firestore; devices never call YouTube.
  let {channels: status = {}, checkedAt = ''} = read(STATUS, {});
  let cloud = null, admin = false, chat = [], errors = {};

  const when = value => {
    const date = new Date(value);
    return value && !isNaN(date) ? date.toLocaleString(undefined, {dateStyle: 'medium', timeStyle: 'short'}) : '';
  };
  const link = value => { try { const url = new URL(value); return url.protocol === 'https:' ? url.href : ''; } catch { return ''; } };
  const lines = text => esc(text).replace(/\n/g, '<br>');
  const thumbnail = videoId => 'https://i.ytimg.com/vi/' + videoId + '/hqdefault.jpg';
  // Parents can hide live streams in Parent controls.
  const onAir = () => Care.prefs.live() ? data.live.filter(channel => status[channel.id]?.videoId) : [];
  const upcoming = item => !item.when || Date.parse(item.when) > Date.now() - PAST;

  // Discover

  function homeHtml() {
    const live = onAir().map(channel => {
      const now = status[channel.id];
      return '<button class="card" data-live="' + esc(channel.id) + '"><div class="thumb"><img alt="" loading="lazy" referrerpolicy="no-referrer" src="' +
        esc(thumbnail(now.videoId)) + '"><span class="live-tag">● LIVE</span></div><strong>' + esc(channel.title) + '</strong><small>' + esc(now.title) + '</small></button>';
    }).join('');
    const announcements = data.announcements.map(item => '<article class="notice" tabindex="0"><strong>' + esc(item.title) + '</strong><p>' +
      lines(item.body) + '</p><small>' + esc(when(item.updatedAt)) + '</small></article>').join('');
    const events = data.events.filter(upcoming).sort((a, b) => String(a.when).localeCompare(String(b.when))).map(item => {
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

  // Admin panel

  const liveLabel = channel => {
    const now = status[channel.id], at = checkedAt ? ' · checked ' + when(checkedAt) : '';
    return !now ? 'Waiting for the next check (every 10 minutes)' : (now.videoId ? '● Live now' : now.error ? 'Couldn’t check YouTube' : 'Not live') + at;
  };

  function rows(kind) {
    const detail = {announcements: item => when(item.updatedAt), events: item => (upcoming(item) ? '' : 'Past, hidden from Discover · ') + when(item.when), live: liveLabel}[kind];
    return data[kind].map(item => '<div class="row"><span>' + esc(item.title) + '<small class="row-detail">' + esc(detail(item)) + '</small></span>' +
      '<button data-admin="edit" data-kind="' + kind + '" data-id="' + esc(item.id) + '" aria-label="Edit ' + esc(item.title) + '">Edit</button>' +
      '<button data-admin="remove" data-kind="' + kind + '" data-id="' + esc(item.id) + '" aria-label="Remove ' + esc(item.title) + '">Remove</button></div>').join('') ||
      '<p class="muted">Nothing added yet.</p>';
  }

  // Admin chat: a button in the corner of every page that opens into a panel.

  const chatBox = () => document.getElementById('admin-chat');
  const chatOpen = () => Boolean(chatBox()) && !document.getElementById('chat-panel').hidden;

  function messages() {
    return chat.map(message => '<li' + (message.mine ? ' class="mine"' : '') + '><small>' + esc(message.mine ? 'You' : message.name || message.email) +
      ' · ' + esc(when(message.createdAt)) + '</small><span>' + lines(message.text) + '</span></li>').join('') ||
      '<li class="chat-empty">No messages yet. Say what you changed.</li>';
  }

  function paintChat() {
    if (!chatBox()) return;
    const log = document.getElementById('chat-log'), html = messages();
    if (log.dataset.content !== html) {
      // Follow new messages, unless the reader has scrolled up to older ones.
      const follow = log.scrollHeight - log.scrollTop - log.clientHeight < 60 || chat.at(-1)?.mine;
      log.innerHTML = html;
      log.dataset.content = html;
      if (follow) log.scrollTop = log.scrollHeight;
    }
    const problem = errors.chat || '', box = document.getElementById('chat-error');
    if (box.textContent !== problem) box.textContent = problem;
    const open = chatOpen(), latest = chat.at(-1)?.createdAt;
    if (open && latest) write(SEEN, latest);
    const unread = open ? 0 : chat.filter(message => !message.mine && message.createdAt > read(SEEN, '')).length;
    const badge = document.getElementById('chat-badge');
    badge.hidden = !unread;
    badge.textContent = unread > 9 ? '9+' : String(unread);
    document.getElementById('chat-toggle').setAttribute('aria-label',
      open ? 'Minimise admin chat' : 'Open admin chat' + (unread ? ', ' + unread + ' unread' : ''));
  }

  function showChat(open) {
    if (!chatBox()) return;
    document.getElementById('chat-panel').hidden = !open;
    document.getElementById('chat-toggle').setAttribute('aria-expanded', String(open));
    paintChat();
    const log = document.getElementById('chat-log');
    if (open) log.scrollTop = log.scrollHeight;
    (open ? document.querySelector('#chat-form input') : document.getElementById('chat-toggle')).focus({preventScroll: true});
  }

  // Used by Escape and the TV remote's Back button.
  function closeChat() {
    if (!chatOpen()) return false;
    showChat(false);
    return true;
  }

  function mountChat() {
    if (chatBox()) return;
    document.body.insertAdjacentHTML('beforeend', '<div id="admin-chat"><section id="chat-panel" role="dialog" aria-labelledby="chat-heading" hidden>' +
      '<div class="chat-head"><div><h2 id="chat-heading">Admin chat</h2><small>Only admins can read this</small></div>' +
      '<button type="button" id="chat-close" aria-label="Minimise admin chat">✕</button></div>' +
      '<ol id="chat-log" tabindex="0" aria-live="polite"></ol><p class="err" id="chat-error" role="alert"></p>' +
      '<form id="chat-form"><input name="text" maxlength="500" required autocomplete="off" aria-label="Message" placeholder="I changed…">' +
      '<button class="primary">Send</button></form></section>' +
      '<button type="button" id="chat-toggle" aria-expanded="false" aria-controls="chat-panel">' +
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-5 4v-4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z"/></svg>' +
      '<span id="chat-badge" hidden></span></button></div>');
    document.getElementById('chat-toggle').onclick = () => showChat(!chatOpen());
    document.getElementById('chat-close').onclick = () => showChat(false);
    document.getElementById('chat-form').onsubmit = event => { event.preventDefault(); sendChat(event.target); };
    chatBox().onkeydown = event => { if (event.key === 'Escape' && closeChat()) event.preventDefault(); };
    paintChat();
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
    paintChat();
    let changed = set(target, homeHtml());
    if (document.getElementById('admin-page')) {
      for (const kind of Object.keys(NAMES)) changed = set(document.getElementById('admin-' + kind), rows(kind)) || changed;
      const problem = Object.values(errors).find(Boolean) || '', box = document.getElementById('admin-error');
      if (box.textContent !== problem) box.textContent = problem;
    }
    if (changed && restore && (!document.activeElement?.isConnected || document.activeElement === document.body)) document.querySelector(restore)?.focus({preventScroll: true});
  }

  function adminPage(main) {
    if (!document.getElementById('admin-page')) {
      const section = (kind, title, add, hint) => '<div class="bar"><h2>' + title + '</h2><button data-admin="edit" data-kind="' + kind + '">' + add + '</button></div>' +
        '<p class="muted">' + hint + '</p><div id="admin-' + kind + '"></div>';
      const tabs = [['community', 'Community'], ['videos', 'Videos'], ['categories', 'Categories'], ['channels', 'Channels']];
      main.innerHTML = '<div id="admin-page"><section class="page"><div class="eyebrow">Admins only</div><h1>Admin panel</h1></section>' +
        '<div class="admin-tabs" role="tablist" aria-label="Admin sections">' + tabs.map(([id, label]) =>
          '<button role="tab" data-admin="tab" data-kind="' + id + '" aria-selected="' + (tab === id) + '">' + label + '</button>').join('') + '</div>' +
        '<p class="err" id="admin-error" role="alert"></p><div id="admin-pane-catalog" role="tabpanel"></div><div id="admin-pane-community" role="tabpanel">' +
        section('announcements', 'Announcements', 'Add announcement', 'Everyone sees these on Discover.') +
        section('events', 'Events', 'Add event', 'Date, place and details, shown on Discover.') +
        section('live', 'Live channels', 'Add channel', 'A channel appears under Live now on Discover while it is streaming. A scheduled check updates the status every 10 minutes, so a new channel can take that long to show. Some broadcasters stream from a separate channel: for Madani Channel add @MadaniChannelUrduLive, not the main channel.') +
        '</div></div>';
    }
    showTab();
    paint();
  }

  // Community holds announcements, events and live channels; the other tabs edit the shared catalogue (admin-catalog.js).
  let tab = sessionStorage.getItem('strand.admin.tab') || 'community';
  function showTab(next = tab) {
    tab = next;
    try { sessionStorage.setItem('strand.admin.tab', tab); } catch {}
    document.querySelectorAll('.admin-tabs [data-admin="tab"]').forEach(b => b.setAttribute('aria-selected', String(b.dataset.kind === tab)));
    const community = document.getElementById('admin-pane-community'), catalog = document.getElementById('admin-pane-catalog');
    if (!community) return;
    community.hidden = tab !== 'community';
    catalog.hidden = tab === 'community';
    if (tab !== 'community') AdminCatalog.render(catalog, tab);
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

  const action = ({admin: verb, kind, id}) => verb === 'tab' ? showTab(kind) : verb === 'remove' ? remove(kind, id) : edit(kind, id);

  // Updates from Firebase

  function connect(service) { cloud = service; }
  function update(next) {
    data = clean(next);
    write(CACHE, data);
    paint();
  }
  function setLive(channels, at) {
    status = channels && typeof channels === 'object' ? channels : {};
    checkedAt = at;
    write(STATUS, {channels: status, checkedAt});
    paint();
  }
  function setAdmin(value) {
    admin = value;
    if (admin) return mountChat();
    chat = []; errors = {};
    chatBox()?.remove();
  }
  function setChat(next) { chat = next; errors.chat = ''; paint(); }
  function fail(source, message) { errors[source] = message; paint(); }

  // Past events drop off Discover without waiting for a Firebase update.
  setInterval(paint, 30 * 60_000);

  return {home, watch, adminPage, action, closeChat, connect, update, setAdmin, setChat, setLive, fail};
})();
