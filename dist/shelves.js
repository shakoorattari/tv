'use strict';
// Home shelves (Latest, Most watched, Today's picks, topics), the language filter, and the organizer that
// lets a family reorder or hide shelves and categories. Preferences stay on this device.
const Shelves = (() => {
  const KEY = 'strand.shelves.v1';
  const SECTIONS = [
    {id: 'recent', label: 'Continue watching', icon: '▶️', hint: 'Videos you watched lately, on this device'},
    {id: 'later', label: 'Watch later', icon: '🔖', hint: 'Videos saved with the bookmark button in the player'},
    {id: 'latest', label: 'Latest videos', icon: '🆕', hint: 'Newest uploads from every channel'},
    {id: 'popular', label: 'Most watched', icon: '🔥', hint: 'Favourites with the most views'},
    {id: 'picks', label: 'Today’s picks', icon: '🎲', hint: 'A fresh mix every day'},
    {id: 'quran', label: 'Quran & duas', icon: '📖', hint: 'Learn the Quran, kalimas and daily duas',
      categories: ['Quran & Arabic Learning', 'Duas & Daily Habits']},
    {id: 'nasheeds', label: 'Nasheeds & poems', icon: '🎵', hint: 'Hamd, naat, salam and poems',
      categories: ['Poems & Nasheeds', 'Hamd, Naat & Salam']},
  ];
  const LANGUAGES = [['', 'All'], ['Urdu', 'Urdu'], ['English', 'English'], ['Arabic', 'العربية']];
  const ROW = 14, PER_CATEGORY = 3, FRESH_DAYS = 14;

  // Bundled stats are the fallback; fresher ones published to Firestore by the scheduled job win per title.
  let live = {};
  // Uploads the channel sync imported carry their publish date, so they appear under Latest videos right away.
  let feedStats = {};
  const stats = id => live[id] || (typeof kidsStats === 'object' && kidsStats[id]) || feedStats[id] || null;
  function setFeedStats(feed) {
    feedStats = {};
    for (const v of Array.isArray(feed) ? feed : []) if (/^\d{4}-\d{2}-\d{2}$/.test(v?.published || '')) feedStats[v.id] = [v.published, 0];
  }
  const LIVE_KEY = 'strand.stats.v1', LIVE_TTL = 6 * 36e5;
  const valid = ([date, views]) => /^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(views) && views >= 0;
  const accept = data => {
    const next = {};
    if (data && typeof data === 'object') for (const [id, v] of Object.entries(data)) if (/^[\w-]{11}$/.test(id) && Array.isArray(v) && valid(v)) next[id] = [v[0], v[1]];
    return next;
  };
  // Resolves true when newer stats were applied, so the caller can redraw.
  async function loadLive(config) {
    try {
      const saved = JSON.parse(localStorage.getItem(LIVE_KEY));
      if (saved && Date.now() - saved.at < LIVE_TTL) { live = accept(saved.data); return false; }
      if (saved) live = accept(saved.data);
    } catch {}
    if (!config?.projectId || !config?.apiKey || !navigator.onLine) return Object.keys(live).length > 0;
    try {
      const url = 'https://firestore.googleapis.com/v1/projects/' + encodeURIComponent(config.projectId) + '/databases/(default)/documents/stats/current?key=' + encodeURIComponent(config.apiKey);
      const res = await fetch(url, {signal: AbortSignal.timeout(10000), credentials: 'omit', referrerPolicy: 'no-referrer'});
      if (!res.ok) return false;
      const data = accept(JSON.parse((await res.json()).fields?.json?.stringValue || '{}'));
      if (!Object.keys(data).length) return false;
      live = data;
      try { localStorage.setItem(LIVE_KEY, JSON.stringify({at: Date.now(), data})); } catch {}
      return true;
    } catch { return false; }
  }
  const day = iso => Date.parse(iso + 'T00:00:00Z');

  function read() {
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem(KEY)) || {}; } catch {}
    const list = value => Array.isArray(value) ? value.filter(x => typeof x === 'string') : [];
    return {
      sections: {order: list(saved.sections?.order), hidden: list(saved.sections?.hidden)},
      categories: {order: list(saved.categories?.order), hidden: list(saved.categories?.hidden)},
      language: LANGUAGES.some(([id]) => id === saved.language) ? saved.language : '',
    };
  }
  let prefs = read();
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(prefs)); } catch {} };

  const language = video => {
    const first = (video.description || '').split(' · ')[0];
    return LANGUAGES.some(([id]) => id && id === first) ? first : '';
  };
  const inLanguage = video => !prefs.language || language(video) === prefs.language;

  // Saved order first, anything new after it in its default order.
  const ordered = (all, order) => [...order.filter(x => all.includes(x)), ...all.filter(x => !order.includes(x))];
  const sectionIds = () => {
    const ids = ordered(SECTIONS.map(s => s.id), prefs.sections.order);
    // "Continue watching" leads until the family moves it themselves.
    return prefs.sections.order.includes('recent') ? ids : ['recent', ...ids.filter(id => id !== 'recent')];
  };

  // Recently started videos, newest first. Kept per device (and per staging/production, via the storage prefix).
  const HISTORY = 'strand.recent.v1', HISTORY_MAX = 20;
  const history = () => {
    try { const list = JSON.parse(localStorage.getItem(HISTORY)); return Array.isArray(list) ? list.filter(x => typeof x === 'string') : []; } catch { return []; }
  };
  function recordWatched(id) {
    if (typeof id !== 'string' || !id) return;
    try { localStorage.setItem(HISTORY, JSON.stringify([id, ...history().filter(x => x !== id)].slice(0, HISTORY_MAX))); } catch {}
  }
  function clearHistory() { try { localStorage.removeItem(HISTORY); } catch {} }

  // Every word typed must appear in the title, category or description.
  function matches(video, query) {
    const words = String(query || '').toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return true;
    const text = [video.title, video.category, video.description].join(' ').toLowerCase();
    return words.every(w => text.includes(w));
  }

  // Spread a ranked list over categories so one channel can't fill a whole row.
  function spread(ranked, limit = ROW) {
    const taken = new Map(), out = [];
    for (const video of ranked) {
      if ((taken.get(video.category) || 0) >= PER_CATEGORY) continue;
      taken.set(video.category, (taken.get(video.category) || 0) + 1);
      out.push(video);
      if (out.length === limit) break;
    }
    return out;
  }

  // The same pick for everyone on the same day, so a family sees the same "Today's picks" on every device.
  function seeded(text) {
    let h = 2166136261;
    for (const c of text) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
    return () => (h = Math.imul(h ^ (h >>> 15), 2246822507) >>> 0) / 4294967296;
  }

  function pick(section, titles, today) {
    if (section.id === 'recent') {
      const byId = new Map(titles.map(v => [v.id, v]));
      return history().map(id => byId.get(id)).filter(Boolean).slice(0, ROW);
    }
    if (section.id === 'later') {
      const byId = new Map(titles.map(v => [v.id, v]));
      return Care.later.ids().map(id => byId.get(id)).filter(Boolean).slice(0, ROW);
    }
    const withStats = titles.filter(v => stats(v.id));
    if (section.id === 'latest') {
      return spread(withStats.sort((a, b) => day(stats(b.id)[0]) - day(stats(a.id)[0]) || stats(b.id)[1] - stats(a.id)[1]));
    }
    if (section.id === 'popular') return spread(withStats.sort((a, b) => stats(b.id)[1] - stats(a.id)[1]));
    if (section.id === 'picks') {
      const random = seeded(today), pool = [...titles];
      for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
      return spread(pool);
    }
    const mine = titles.filter(v => section.categories.includes(v.category));
    return spread(mine.sort((a, b) => (stats(b.id)?.[1] || 0) - (stats(a.id)?.[1] || 0)), 20);
  }

  function html(titles, {card, esc, now = Date.now()}) {
    const today = new Date(now).toISOString().slice(0, 10);
    const pool = titles.filter(inLanguage);
    return sectionIds().filter(id => !prefs.sections.hidden.includes(id)).map(id => {
      const section = SECTIONS.find(s => s.id === id);
      const videos = pick(section, pool, today);
      if (videos.length < (id === 'recent' || id === 'later' ? 1 : 3)) return '';
      const cards = videos.map(v => {
        const markup = card(v);
        const fresh = id === 'latest' && stats(v.id) && now - day(stats(v.id)[0]) < FRESH_DAYS * 864e5;
        return '<div class="shelf-item">' + (fresh ? markup.replace('<span class="tag">', '<span class="new-badge">NEW</span><span class="tag">') : markup) + '</div>';
      }).join('');
      return '<section class="shelf" aria-labelledby="shelf-' + esc(id) + '"><div class="bar"><h2 id="shelf-' + esc(id) + '"><span aria-hidden="true">' +
        section.icon + '</span> ' + esc(section.label) + '</h2>' +
        (id === 'recent' ? '<button class="shelf-clear" data-clear-recent title="Clear this row">Clear</button>' : '') + '</div><div class="shelf-row" role="list" tabindex="-1">' + cards + '</div></section>';
    }).join('');
  }

  function languageBar(esc) {
    return '<div class="languages" role="group" aria-label="Language">' + LANGUAGES.map(([id, label]) =>
      '<button data-lang="' + esc(id) + '" aria-pressed="' + (prefs.language === id) + '" class="' + (prefs.language === id ? 'active' : '') + '"' +
      (id === 'Arabic' ? ' lang="ar"' : '') + '>' + esc(label) + '</button>').join('') + '</div>';
  }

  // Category chips in the family's order, hiding the ones they hid (a selected category always shows).
  function categories(all, selected) {
    return ordered(all, prefs.categories.order).filter(c => c === selected || !prefs.categories.hidden.includes(c));
  }

  function setLanguage(id) { prefs.language = LANGUAGES.some(([x]) => x === id) ? id : ''; save(); }
  const hiddenCount = () => prefs.sections.hidden.length + prefs.categories.hidden.length;

  function organizer({show, esc, label, allCategories, onChange, onClose}) {
    const draw = (focus) => {
      const rows = (kind, ids, titleOf, hiddenList) => ids.map((id, i) =>
        '<li class="org-row"><label class="org-show"><input type="checkbox" data-org="' + kind + '" data-id="' + esc(id) + '"' +
        (hiddenList.includes(id) ? '' : ' checked') + '> <span>' + titleOf(id) + '</span></label>' +
        '<button data-move="-1" data-kind="' + kind + '" data-id="' + esc(id) + '" aria-label="Move up"' + (i ? '' : ' disabled') + '>↑</button>' +
        '<button data-move="1" data-kind="' + kind + '" data-id="' + esc(id) + '" aria-label="Move down"' + (i === ids.length - 1 ? ' disabled' : '') + '>↓</button></li>').join('');
      const sections = sectionIds(), cats = ordered(allCategories, prefs.categories.order);
      show('Organize Strand TV',
        '<p class="muted">Tick what to show, and use the arrows to move things up or down. This is saved on this device.</p>' +
        '<h3 class="org-title">Home shelves</h3><ul class="org-list">' + rows('sections', sections, id => {
          const s = SECTIONS.find(x => x.id === id);
          return '<span aria-hidden="true">' + s.icon + '</span> ' + esc(s.label) + '<small>' + esc(s.hint) + '</small>';
        }, prefs.sections.hidden) + '</ul>' +
        '<h3 class="org-title">Categories</h3><ul class="org-list">' + rows('categories', cats, id => '<span>' + esc(label(id)) + '</span>', prefs.categories.hidden) + '</ul>' +
        '<div class="actions"><button data-org-reset>Reset to default</button><button class="primary" data-org-done>Done</button></div>');
      const body = document.querySelector('#body');
      if (focus) body.querySelector(focus)?.focus();
    };
    const selector = (kind, id, move) => '[data-kind="' + kind + '"][data-id="' + CSS.escape(id) + '"][data-move="' + move + '"]';
    const handle = e => {
      const t = e.target.closest('button,input');
      if (!t) return;
      const d = t.dataset;
      if (d.orgDone !== undefined) return document.querySelector('#modal').close();
      if (d.orgReset !== undefined) { prefs = {...prefs, sections: {order: [], hidden: []}, categories: {order: [], hidden: []}}; save(); onChange(); return draw(); }
      if (d.move) {
        const group = prefs[d.kind], base = d.kind === 'sections' ? sectionIds() : ordered(allCategories, group.order);
        const i = base.indexOf(d.id), j = i + Number(d.move);
        if (i < 0 || j < 0 || j >= base.length) return;
        [base[i], base[j]] = [base[j], base[i]];
        group.order = base; save(); onChange();
        draw(selector(d.kind, d.id, d.move) + ':not([disabled])');
        const pane = document.querySelector('#body');
        if (!pane.contains(document.activeElement)) pane.querySelector('[data-kind="' + d.kind + '"][data-id="' + CSS.escape(d.id) + '"]:not([disabled])')?.focus();
        return;
      }
      if (t.type === 'checkbox' && d.org) {
        const group = prefs[d.org];
        group.hidden = t.checked ? group.hidden.filter(x => x !== d.id) : [...new Set([...group.hidden, d.id])];
        save(); onChange();
      }
    };
    draw();
    const body = document.querySelector('#body');
    body.addEventListener('click', handle);
    body.addEventListener('change', handle);
    document.querySelector('#modal').addEventListener('close', function done() {
      body.removeEventListener('click', handle);
      body.removeEventListener('change', handle);
      this.removeEventListener('close', done);
      onClose?.();
    });
  }

  return {html, loadLive, setFeedStats, recordWatched, clearHistory, matches, languageBar, categories, setLanguage, inLanguage, organizer, hiddenCount, get language() { return prefs.language; }};
})();
