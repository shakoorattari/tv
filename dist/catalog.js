'use strict';
// The shared catalogue everyone sees, built from three layers that never overwrite each other:
//   1. the bundled kids catalogue (dist/kids-catalog.js), shipped with each release;
//   2. videos the hourly channel sync imported (Firestore catalog/feed, newest first);
//   3. the admins' changes (Firestore catalog/overrides): added or edited videos, hidden videos,
//      and category names, order and visibility.
// So a new release or a new upload still reaches everyone, and admin edits survive both.
// Titles and descriptions are kept exactly as stored; nothing here rewrites text.
const Catalog = (() => {
  const FIELDS = ['title', 'description', 'category', 'url', 'art'];
  const isMap = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
  const map = value => isMap(value) ? value : {};
  const strings = value => Array.isArray(value) ? [...new Set(value.filter(x => typeof x === 'string' && x))] : [];
  const patch = value => Object.fromEntries(FIELDS.filter(f => typeof map(value)[f] === 'string').map(f => [f, value[f]]));

  // Always returns the full shape, whatever Firestore held.
  function normalize(overrides) {
    const o = map(overrides), c = map(o.categories);
    return {
      videos: Object.fromEntries(Object.entries(map(o.videos)).map(([id, p]) => [id, patch(p)])),
      hidden: strings(o.hidden),
      categories: {
        order: strings(c.order), hidden: strings(c.hidden), added: strings(c.added),
        renamed: Object.fromEntries(Object.entries(map(c.renamed)).filter(([from, to]) => typeof to === 'string' && to && to !== from)),
      },
    };
  }

  const SOURCE_RANK = {admin: 0, channel: 1, bundle: 2};

  // admin: true keeps hidden videos and categories, marked, for the admin panel.
  function build(bundle, overrides, feed, {admin = false} = {}) {
    const o = normalize(overrides);
    const rename = name => o.categories.renamed[name] || name;
    const byId = new Map(), urls = new Set();
    for (const v of bundle?.videos || []) { byId.set(v.id, {...v, source: 'bundle'}); urls.add(v.url); }
    for (const v of Array.isArray(feed) ? feed : []) {
      if (!v || typeof v.id !== 'string' || typeof v.url !== 'string' || byId.has(v.id) || urls.has(v.url)) continue;
      byId.set(v.id, {...v, source: 'channel'});
      urls.add(v.url);
    }
    for (const [id, p] of Object.entries(o.videos)) {
      const base = byId.get(id);
      if (base) byId.set(id, {...base, ...p, edited: true});
      else if (p.url && p.title && p.category) byId.set(id, {art: 'youtube', description: '', ...p, id, source: 'admin'});
    }
    const hiddenIds = new Set(o.hidden), hiddenCats = new Set(o.categories.hidden);
    let videos = [...byId.values()].map(v => ({...v, category: rename(v.category)}))
      .map((v, i) => [v, i]).sort((a, b) => SOURCE_RANK[a[0].source] - SOURCE_RANK[b[0].source] || a[1] - b[1]).map(([v]) => v);
    if (admin) videos = videos.map(v => ({...v, hidden: hiddenIds.has(v.id)}));
    else videos = videos.filter(v => !hiddenIds.has(v.id) && !hiddenCats.has(v.category));
    const names = [...new Set([...(bundle?.categories || []).map(rename), ...[...byId.values()].map(v => rename(v.category)), ...o.categories.added])];
    const ordered = [...o.categories.order.filter(n => names.includes(n)), ...names.filter(n => !o.categories.order.includes(n))];
    // Viewers never see an empty or hidden category; admins see every one.
    const filled = new Set(videos.map(v => v.category));
    return {categories: admin ? ordered : ordered.filter(n => !hiddenCats.has(n) && filled.has(n)), videos, channels: []};
  }

  // Edits on the normalized overrides. Each returns nothing and changes o in place.
  const replace = (list, from, to) => list.map(x => x === from ? to : x);
  function renameCategory(o, from, to) {
    if (!to || from === to) return;
    let mapped = false;
    for (const [orig, name] of Object.entries(o.categories.renamed)) if (name === from) { o.categories.renamed[orig] = to; mapped = true; }
    if (!mapped) o.categories.renamed[from] = to;
    for (const [orig, name] of Object.entries(o.categories.renamed)) if (orig === name) delete o.categories.renamed[orig];
    for (const p of Object.values(o.videos)) if (p.category === from) p.category = to;
    o.categories.order = replace(o.categories.order, from, to);
    o.categories.hidden = replace(o.categories.hidden, from, to);
    o.categories.added = replace(o.categories.added, from, to);
  }
  function moveCategory(o, all, name, step) {
    const order = [...all], i = order.indexOf(name), j = i + step;
    if (i < 0 || j < 0 || j >= order.length) return;
    [order[i], order[j]] = [order[j], order[i]];
    o.categories.order = order;
  }
  const toggle = (list, value, on) => on ? [...new Set([...list, value])] : list.filter(x => x !== value);

  return {normalize, build, renameCategory, moveCategory, toggle};
})();
