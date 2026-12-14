'use strict';
// The admin panel's Videos, Categories and Channels tabs: they edit the shared catalogue everyone sees
// (Firestore catalog/overrides and catalog/channels; how the layers combine is in catalog.js).
// Every change is a transaction and is logged in the admin chat so the other admins know what happened.
const AdminCatalog = (() => {
  const PAGE = 60, LANGUAGES = [['Urdu', 'Urdu'], ['English', 'English'], ['Arabic', 'Arabic'], ['auto', 'Detect from each title']];
  const SOURCES = {admin: 'Added by an admin', channel: 'From a subscribed channel', bundle: 'Built in'};
  let cloud = null, layers = null, pane = null, tab = '', shown = PAGE;
  const filters = {q: '', category: '', source: ''};

  const view = () => Catalog.build(seed, layers?.overrides, layers?.feed, {admin: true});
  const when = value => { const d = new Date(value); return value && !isNaN(d) ? d.toLocaleString(undefined, {dateStyle: 'medium', timeStyle: 'short'}) : ''; };
  const options = (list, selected) => list.map(([value, label]) => '<option value="' + esc(value) + '"' + (value === selected ? ' selected' : '') + '>' + esc(label) + '</option>').join('');
  const log = text => cloud?.sendChat('📝 ' + text).catch(() => {});
  const ready = () => { if (!cloud) throw Error('Admin access is required.'); if (!navigator.onLine) throw Error('Connect to the internet to save changes.'); };
  const refused = err => err?.code === 'permission-denied' ? Error('Firebase refused the change. Publish the latest firestore.rules.') : err;

  async function saveOverrides(change) {
    ready();
    try {
      await cloud.saveCatalog('overrides', doc => {
        const o = Catalog.normalize(doc);
        change(o);
        for (const key of Object.keys(doc)) delete doc[key];
        Object.assign(doc, o);
      });
    } catch (err) { throw refused(err); }
  }
  async function saveChannels(change) {
    ready();
    try { await cloud.saveCatalog('channels', doc => { doc.items = change(Array.isArray(doc.items) ? doc.items : []); }); }
    catch (err) { throw refused(err); }
  }
  // Runs a quick change outside a dialog and reports failures in the status line.
  const quick = (change, message) => change().then(() => log(message)).catch(err => notice(err.message));

  // Videos

  function matches(v) {
    const q = filters.q.trim().toLowerCase();
    if (q && !(v.title + ' ' + (v.description || '') + ' ' + v.category).toLowerCase().includes(q)) return false;
    if (filters.category && v.category !== filters.category) return false;
    if (filters.source === 'hidden') return v.hidden;
    if (filters.source === 'edited') return v.edited;
    return !filters.source || v.source === filters.source;
  }

  function videoRows() {
    const all = view().videos.filter(matches);
    const rows = all.slice(0, shown).map(v => '<div class="row cat-row' + (v.hidden ? ' is-hidden' : '') + '"><img class="cat-thumb" alt="" loading="lazy" src="' + esc(cover(v)) + '">' +
      '<span>' + esc(v.title) + '<small class="row-detail">' + esc([v.category, SOURCES[v.source], v.edited && 'Edited', v.hidden && 'Hidden from everyone'].filter(Boolean).join(' · ')) + '</small></span>' +
      '<button data-cat="edit-video" data-id="' + esc(v.id) + '">Edit</button>' +
      '<button data-cat="' + (v.hidden ? 'show-video' : 'hide-video') + '" data-id="' + esc(v.id) + '">' + (v.hidden ? 'Show' : 'Hide') + '</button></div>').join('');
    return {html: rows || '<p class="muted">No videos match.</p>', total: all.length};
  }

  function videosTab() {
    const cats = view().categories;
    pane.innerHTML = '<div class="bar"><h2>Videos</h2><button class="primary" data-cat="add-video">Add video</button></div>' +
      '<p class="muted">The catalogue everyone sees. Built-in titles, uploads from subscribed channels and videos added here. Hiding removes a video for everyone without deleting it.</p>' +
      '<div class="cat-tools"><input id="cat-q" type="search" placeholder="Search titles" aria-label="Search videos" value="' + esc(filters.q) + '">' +
      '<select id="cat-category" aria-label="Category">' + options([['', 'All categories'], ...cats.map(c => [c, c])], filters.category) + '</select>' +
      '<select id="cat-source" aria-label="Show">' + options([['', 'All videos'], ['admin', 'Added by admins'], ['channel', 'From subscribed channels'], ['bundle', 'Built in'], ['edited', 'Edited'], ['hidden', 'Hidden']], filters.source) + '</select></div>' +
      '<p class="muted" id="cat-count" role="status"></p><div id="cat-list"></div><button id="cat-more" data-cat="more">Show more</button>';
    pane.oninput = e => {
      if (e.target.id === 'cat-q') filters.q = e.target.value;
      else if (e.target.id === 'cat-category') filters.category = e.target.value;
      else if (e.target.id === 'cat-source') filters.source = e.target.value;
      else return;
      shown = PAGE;
      paintVideos();
    };
    paintVideos();
  }

  function paintVideos() {
    const list = pane?.querySelector('#cat-list');
    if (!list) return;
    const {html, total} = videoRows();
    if (list.dataset.content !== html) { list.innerHTML = html; list.dataset.content = html; }
    pane.querySelector('#cat-count').textContent = total + (total === 1 ? ' video' : ' videos');
    pane.querySelector('#cat-more').hidden = total <= shown;
  }

  function editVideo(id) {
    const built = view(), item = id ? built.videos.find(v => v.id === id) : null;
    if (id && !item) return notice('This video was removed.');
    const admin = !item || item.source === 'admin';
    show(item ? 'Edit video' : 'Add video', '<form>' +
      '<label>Video URL<input name="url" type="url" required value="' + esc(item?.url) + '"' + (admin ? '' : ' readonly') + '></label>' +
      '<img class="cover-preview" alt="Cover artwork preview"><p class="lookup-status" role="status"></p>' +
      '<label>Title<input name="title" maxlength="150" required value="' + esc(item?.title) + '"></label>' +
      '<label>Category<select name="category">' + options(built.categories.map(c => [c, c]), item?.category) + '</select></label>' +
      '<label>Description<textarea name="description" rows="4" maxlength="5000">' + esc(item?.description) + '</textarea></label>' +
      '<label>Cover artwork<select name="art">' + options([['youtube', 'YouTube thumbnail'], ['aurora', 'aurora'], ['coast', 'coast'], ['bloom', 'bloom']], item?.art || 'youtube') + '</select></label>' +
      '<div class="actions"><button class="primary">Save for everyone</button>' +
      (item?.edited && !admin ? '<button type="button" data-restore>Restore original</button>' : '') +
      (item && admin ? '<button type="button" data-delete>Delete</button>' : '') + '</div><p class="err" role="alert"></p></form>');
    const form = body.querySelector('form');
    bindVideoPreview(form, item);
    const extra = (selector, change, message) => {
      const button = form.querySelector(selector);
      if (button) button.onclick = async () => {
        button.disabled = true;
        try { await saveOverrides(change); log(message); modal.close(); }
        catch (err) { form.querySelector('.err').textContent = err.message; button.disabled = false; }
      };
    };
    extra('[data-restore]', o => { delete o.videos[id]; }, 'Restored the original details of “' + item?.title + '”');
    extra('[data-delete]', o => { delete o.videos[id]; o.hidden = o.hidden.filter(x => x !== id); }, 'Deleted “' + item?.title + '”');
    submit(async values => {
      for (const key in values) values[key] = values[key].trim();
      if (!values.title) throw Error('Enter a title.');
      source(values.url);
      const videoId = youtubeVideoId(values.url);
      const key = item?.id || videoId || crypto.randomUUID();
      if (!item && view().videos.some(v => v.id === key || v.url === values.url)) throw Error('This video is already in the catalogue. Search for it under Videos (it may be hidden).');
      const patch = {title: values.title, description: values.description, category: values.category, art: values.art};
      if (admin) patch.url = values.url;
      await saveOverrides(o => { o.videos[key] = {...(o.videos[key] || {}), ...patch}; });
      log((item ? 'Edited' : 'Added') + ' “' + values.title + '” in ' + values.category);
    });
  }

  // Categories

  function categoriesTab() {
    const built = view(), counts = new Map();
    for (const v of built.videos) if (!v.hidden) counts.set(v.category, (counts.get(v.category) || 0) + 1);
    const o = Catalog.normalize(layers?.overrides);
    pane.innerHTML = '<div class="bar"><h2>Categories</h2><button class="primary" data-cat="add-category">Add category</button></div>' +
      '<p class="muted">The order here is the order everyone sees. Hiding a category hides all its videos. A category with no visible videos is not shown on Discover.</p>' +
      built.categories.map((c, i) => {
        const hidden = o.categories.hidden.includes(c), n = counts.get(c) || 0;
        return '<div class="row' + (hidden ? ' is-hidden' : '') + '"><span>' + esc(c) + '<small class="row-detail">' + n + (n === 1 ? ' video' : ' videos') + (hidden ? ' · Hidden from everyone' : '') + '</small></span>' +
          '<button data-cat="up" data-id="' + esc(c) + '" aria-label="Move ' + esc(c) + ' up"' + (i ? '' : ' disabled') + '>↑</button>' +
          '<button data-cat="down" data-id="' + esc(c) + '" aria-label="Move ' + esc(c) + ' down"' + (i === built.categories.length - 1 ? ' disabled' : '') + '>↓</button>' +
          '<button data-cat="rename" data-id="' + esc(c) + '">Rename</button>' +
          '<button data-cat="' + (hidden ? 'show-category' : 'hide-category') + '" data-id="' + esc(c) + '">' + (hidden ? 'Show' : 'Hide') + '</button>' +
          (o.categories.added.includes(c) && !built.videos.some(v => v.category === c) ? '<button data-cat="remove-category" data-id="' + esc(c) + '">Remove</button>' : '') + '</div>';
      }).join('');
  }

  function nameCategory(from) {
    show(from ? 'Rename category' : 'Add category', '<form><label>Name<input name="name" maxlength="90" required value="' + esc(from) + '"></label>' +
      (from ? '<p class="muted">Videos, channel subscriptions and future uploads in this category follow the new name.</p>' : '') +
      '<button class="primary">Save for everyone</button><p class="err" role="alert"></p></form>');
    submit(async ({name}) => {
      name = name.trim();
      if (!name) throw Error('Enter a name.');
      if (name === from) return;
      if (view().categories.includes(name)) throw Error('That category already exists.');
      await saveOverrides(o => {
        if (from) Catalog.renameCategory(o, from, name);
        else o.categories.added = Catalog.toggle(o.categories.added, name, true);
      });
      if (from) await saveChannels(items => items.map(c => c.category === from ? {...c, category: name} : c)).catch(() => {});
      log(from ? 'Renamed the category “' + from + '” to “' + name + '”' : 'Added the category “' + name + '”');
    });
  }

  // Channels

  function channelsTab() {
    const items = layers?.channels || [], status = layers?.status || {};
    pane.innerHTML = '<div class="bar"><h2>Subscribed channels</h2><button class="primary" data-cat="add-channel">Subscribe to a channel</button></div>' +
      '<p class="muted">New uploads from these channels are added for everyone automatically, checked every hour' + (layers?.updatedAt ? ' (last check ' + esc(when(layers.updatedAt)) + ')' : '') +
      '. Lectures, live streams, shorts and other unsuitable titles are always skipped. Use keywords to narrow a channel further.</p>' +
      (items.length ? items.map(c => {
        const s = status[c.id];
        const state = c.enabled === false ? 'Paused' : s?.error ? 'Last check failed: ' + s.error : s ? 'Checked ' + when(s.checkedAt) + ' · ' + s.added + ' new' : 'Waiting for the first check';
        return '<div class="row' + (c.enabled === false ? ' is-hidden' : '') + '"><span>' + esc(c.title) + '<small class="row-detail">' +
          esc([c.category, LANGUAGES.find(([v]) => v === (c.language || 'auto'))?.[1], state].filter(Boolean).join(' · ')) + '</small></span>' +
          '<button data-cat="edit-channel" data-id="' + esc(c.id) + '">Edit</button>' +
          '<button data-cat="' + (c.enabled === false ? 'resume' : 'pause') + '" data-id="' + esc(c.id) + '">' + (c.enabled === false ? 'Resume' : 'Pause') + '</button>' +
          '<button data-cat="unsubscribe" data-id="' + esc(c.id) + '">Unsubscribe</button></div>';
      }).join('') : '<p class="empty">No channels yet. The first hourly check adds the default Dawateislami kids channels.</p>');
  }

  async function resolveChannel(input, name) {
    try { return await ChannelFeeds.resolve(input); }
    catch (err) {
      const id = input.match(/UC[\w-]{22}/)?.[0];
      if (!id) throw Error(err.message + ' Paste the channel’s /channel/UC… link instead.');
      if (!name) throw Error('YouTube lookup is unavailable. Enter the channel name too.');
      return {id, title: name};
    }
  }

  function editChannel(id) {
    const item = (layers?.channels || []).find(c => c.id === id), cats = view().categories;
    show(item ? 'Edit channel' : 'Subscribe to a channel', '<form>' +
      (item ? '<p><strong>' + esc(item.title) + '</strong></p>' :
        '<label>Channel link, @handle or ID<input name="channel" required placeholder="@KidsMadaniChannel"></label>' +
        '<label>Channel name (only if the lookup fails)<input name="name" maxlength="100"></label>') +
      '<label>Category<select name="category">' + options([...cats.map(c => [c, c]), ['__new', 'New category…']], item?.category || cats[0]) + '</select></label>' +
      '<label>New category name<input name="newCategory" maxlength="90"></label>' +
      '<label>Language<select name="language">' + options(LANGUAGES, item?.language || 'Urdu') + '</select></label>' +
      '<label>Only titles containing (optional, comma-separated)<input name="include" maxlength="300" value="' + esc(item?.include) + '" placeholder="episode, cartoon"></label>' +
      '<label>Skip titles containing (optional, comma-separated)<input name="exclude" maxlength="300" value="' + esc(item?.exclude) + '" placeholder="trailer, promo"></label>' +
      '<button class="primary">' + (item ? 'Save for everyone' : 'Subscribe') + '</button><p class="err" role="alert"></p></form>');
    const form = body.querySelector('form'), {category, newCategory} = form.elements;
    const toggleNew = () => { newCategory.closest('label').hidden = category.value !== '__new'; newCategory.required = category.value === '__new'; };
    category.onchange = toggleNew;
    toggleNew();
    submit(async values => {
      for (const key in values) values[key] = values[key].trim();
      const chosen = values.category === '__new' ? values.newCategory : values.category;
      if (!chosen) throw Error('Choose or name a category.');
      const found = item || await resolveChannel(values.channel, values.name);
      const next = {id: found.id, title: found.title, category: chosen, language: values.language, include: values.include, exclude: values.exclude, enabled: item?.enabled !== false};
      await saveChannels(items => {
        const i = items.findIndex(c => c.id === next.id);
        if (!item && i >= 0) throw Error('This channel is already subscribed.');
        if (item && i < 0) throw Error('Another admin unsubscribed this channel.');
        if (i >= 0) items[i] = next; else items.unshift(next);
        return items;
      });
      if (!cats.includes(chosen)) await saveOverrides(o => { o.categories.added = Catalog.toggle(o.categories.added, chosen, true); });
      log((item ? 'Updated the channel ' : 'Subscribed to ') + next.title + ' (' + chosen + ')');
    });
  }

  function unsubscribe(id) {
    const item = (layers?.channels || []).find(c => c.id === id);
    if (!item) return;
    show('Unsubscribe', '<form><p>Stop importing new uploads from “' + esc(item.title) + '”? Videos already imported stay; hide them under Videos if needed.</p>' +
      '<div class="actions"><button>Unsubscribe</button></div><p class="err" role="alert"></p></form>');
    submit(async () => {
      await saveChannels(items => items.filter(c => c.id !== id));
      log('Unsubscribed from ' + item.title);
    });
  }

  // Wiring

  function render(container, which) {
    pane = container;
    tab = which;
    if (which === 'videos') videosTab();
    else if (which === 'categories') categoriesTab();
    else if (which === 'channels') channelsTab();
  }

  function repaint() {
    if (!pane?.isConnected) return;
    if (tab === 'videos') paintVideos();
    else render(pane, tab);
  }

  function action(d, button) {
    const id = d.id, built = () => view();
    const title = () => built().videos.find(v => v.id === id)?.title || id;
    switch (d.cat) {
      case 'more': shown += PAGE; return paintVideos();
      case 'add-video': return editVideo();
      case 'edit-video': return editVideo(id);
      case 'hide-video': return quick(() => saveOverrides(o => { o.hidden = Catalog.toggle(o.hidden, id, true); }), 'Hid “' + title() + '”');
      case 'show-video': return quick(() => saveOverrides(o => { o.hidden = Catalog.toggle(o.hidden, id, false); }), 'Showed “' + title() + '” again');
      case 'add-category': return nameCategory('');
      case 'rename': return nameCategory(id);
      case 'up': case 'down': {
        const all = built().categories;
        return quick(() => saveOverrides(o => Catalog.moveCategory(o, all, id, d.cat === 'up' ? -1 : 1)), 'Moved the category “' + id + '” ' + d.cat)
          .then(() => pane?.querySelector('[data-cat="' + d.cat + '"][data-id="' + CSS.escape(id) + '"]:not([disabled])')?.focus());
      }
      case 'hide-category': return quick(() => saveOverrides(o => { o.categories.hidden = Catalog.toggle(o.categories.hidden, id, true); }), 'Hid the category “' + id + '”');
      case 'show-category': return quick(() => saveOverrides(o => { o.categories.hidden = Catalog.toggle(o.categories.hidden, id, false); }), 'Showed the category “' + id + '” again');
      case 'remove-category': return quick(() => saveOverrides(o => {
        o.categories.added = Catalog.toggle(o.categories.added, id, false);
        o.categories.order = o.categories.order.filter(c => c !== id);
      }), 'Removed the empty category “' + id + '”');
      case 'add-channel': return editChannel();
      case 'edit-channel': return editChannel(id);
      case 'pause': case 'resume': return quick(() => saveChannels(items => items.map(c => c.id === id ? {...c, enabled: d.cat === 'resume'} : c)),
        (d.cat === 'pause' ? 'Paused ' : 'Resumed ') + ((layers?.channels || []).find(c => c.id === id)?.title || id));
      case 'unsubscribe': return unsubscribe(id);
      default: return undefined;
    }
  }

  function connect(service) { cloud = service; }
  function update(next) { layers = next; repaint(); }

  return {render, action, connect, update};
})();
