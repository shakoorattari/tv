'use strict';
// Kid-friendly front door: a rotating "Spotlight" carousel on Discover, a short welcome splash on first open,
// and a sparkle burst when a title is chosen. Everything honours prefers-reduced-motion and works with a TV remote
// (slides, arrows and dots are ordinary focusable buttons, so the app's directional navigation reaches them).
const Spotlight = (() => {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const SLIDES = 7, FRESH_SLIDES = 3, INTERVAL = 6500;
  const state = {picks: null, index: 0, timer: 0, paused: false};
  const SAMPLES = new Set(['spring', 'bunny', 'flower']); // The original demo films aren't part of the kids' spotlight.
  // YouTube's default thumbnail has black bars baked in; the HD one is true 16:9 (older videos fall back on error).
  const wide = url => url.replace('/hqdefault.jpg', '/maxresdefault.jpg');
  const isVideo = v => /^https:\/\/www\.youtube\.com\/watch\?v=[\w-]{11}$/.test(v.url || '');
  const shuffle = list => { for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; } return list; };

  // One title from each shelf in turn, so the carousel always shows variety (Urdu, English and Arabic) rather than one channel.
  function choose(titles) {
    const shelves = new Map();
    for (const v of shuffle(titles.filter(v => isVideo(v) && !SAMPLES.has(v.id)))) {
      if (!shelves.has(v.category)) shelves.set(v.category, []);
      shelves.get(v.category).push(v);
    }
    // The first slides are the newest uploads (one per channel), so a kid opening the app sees what's new first.
    const stats = typeof kidsStats === 'object' ? kidsStats : {};
    const newest = [...shelves.values()].flat().filter(v => stats[v.id]).sort((a, b) => stats[b.id][0].localeCompare(stats[a.id][0]));
    const picks = [], seen = new Set();
    for (const v of newest) {
      if (picks.length >= FRESH_SLIDES) break;
      if (!seen.has(v.category)) { seen.add(v.category); picks.push(v); }
    }
    for (const v of picks) shelves.get(v.category).splice(shelves.get(v.category).indexOf(v), 1);
    const lists = shuffle([...shelves.values()]);
    while (picks.length < SLIDES && lists.some(l => l.length)) for (const l of lists) if (l.length && picks.length < SLIDES) picks.push(l.shift());
    return picks;
  }

  // Descriptions read "Language · Channel · Series"; older entries are plain text.
  function copy(v) {
    const [language, channel, ...rest] = ArabicText.fix(v.description || '').split(' · ');
    return /^(Urdu|English|Arabic)$/.test(language) ? {chip: language + ' · ' + (channel || ArabicText.category(v.category)), text: rest.join(' · ')} : {chip: ArabicText.category(v.category), text: ArabicText.fix(v.description || '')};
  }

  function html(titles, {esc, cover}) {
    if (!state.picks || state.picks.some(p => !titles.some(t => t.id === p.id))) { state.picks = choose(titles); state.index = 0; }
    const picks = state.picks;
    if (!picks.length) return '';
    const sky = ['✦', '☾', '★', '✿', '✧', '☁', '✦', '★'].map(s => '<span>' + s + '</span>').join('');
    const slides = picks.map((v, i) => {
      const c = copy(v);
      return '<article class="slide' + (i === state.index ? ' on' : '') + '" data-slide="' + i + '" aria-roledescription="slide" aria-label="' + (i + 1) + ' of ' + picks.length + '"' + (i === state.index ? '' : ' aria-hidden="true"') + '>' +
        '<img class="slide-bg" alt="" src="' + esc(wide(cover(v))) + '" data-id="' + esc(v.id) + '"' + (i ? ' loading="lazy"' : ' fetchpriority="high"') + ' decoding="async">' +
        '<div class="slide-shade"></div><div class="slide-copy"><span class="slide-chip">' + esc(c.chip) + '</span><h2>' + esc(ArabicText.fix(v.title)) + '</h2>' +
        (c.text ? '<p>' + esc(c.text) + '</p>' : '') +
        '<button class="primary" data-play="' + esc(v.id) + '"' + (i === state.index ? '' : ' tabindex="-1"') + '>▶ &nbsp; Watch now</button></div></article>';
    }).join('');
    const dots = picks.map((v, i) => '<button class="dot' + (i === state.index ? ' on' : '') + '" data-dot="' + i + '" aria-label="Show ' + (i + 1) + ' of ' + picks.length + '"' + (i === state.index ? ' aria-current="true"' : '') + '></button>').join('');
    return '<section class="spotlight" aria-roledescription="carousel" aria-label="Featured for kids"><div class="sky" aria-hidden="true">' + sky + '</div>' +
      slides + '<button class="slide-arrow prev" aria-label="Previous video">‹</button><button class="slide-arrow next" aria-label="Next video">›</button><div class="dots">' + dots + '</div></section>';
  }

  function mount(root) {
    clearInterval(state.timer);
    const el = root.querySelector('.spotlight');
    if (!el) return;
    const slides = [...el.querySelectorAll('.slide')], dots = [...el.querySelectorAll('.dot')];
    const go = i => {
      state.index = (i + slides.length) % slides.length;
      slides.forEach((s, n) => {
        const on = n === state.index;
        s.classList.toggle('on', on);
        on ? s.removeAttribute('aria-hidden') : s.setAttribute('aria-hidden', 'true');
        s.querySelector('[data-play]').tabIndex = on ? 0 : -1;
      });
      dots.forEach((d, n) => { d.classList.toggle('on', n === state.index); n === state.index ? d.setAttribute('aria-current', 'true') : d.removeAttribute('aria-current'); });
      // Restart the dot's progress animation.
      el.classList.remove('tick'); void el.offsetWidth; el.classList.add('tick');
    };
    const play = () => {
      clearInterval(state.timer);
      if (reduce.matches || slides.length < 2) return;
      el.classList.add('tick');
      state.timer = setInterval(() => {
        if (!el.isConnected) return clearInterval(state.timer);
        if (!state.paused && !document.hidden) go(state.index + 1);
      }, INTERVAL);
    };
    const hold = on => { state.paused = on; el.classList.toggle('held', on); };
    el.querySelector('.prev').onclick = () => { go(state.index - 1); play(); };
    el.querySelector('.next').onclick = () => { go(state.index + 1); play(); };
    dots.forEach(d => d.onclick = () => { go(Number(d.dataset.dot)); play(); });
    el.addEventListener('pointerenter', e => e.pointerType === 'mouse' && hold(true));
    el.addEventListener('pointerleave', e => e.pointerType === 'mouse' && hold(false));
    // On the hero's Watch button, Left and Right flip slides, so a remote needs no extra stops on tiny arrows and dots.
    el.addEventListener('keydown', e => {
      if (!e.target.matches('.primary') || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
      e.preventDefault(); e.stopPropagation();
      go(state.index + (e.key === 'ArrowLeft' ? -1 : 1));
      el.querySelector('.slide.on .primary')?.focus({preventScroll: true});
    });
    el.addEventListener('focusin', () => hold(true));
    el.addEventListener('focusout', () => hold(false));
    let startX = null;
    el.addEventListener('pointerdown', e => { startX = e.clientX; });
    el.addEventListener('pointerup', e => {
      if (startX !== null && Math.abs(e.clientX - startX) > 45) { go(state.index + (e.clientX < startX ? 1 : -1)); play(); }
      startX = null;
    });
    el.addEventListener('pointercancel', () => { startX = null; });
    el.querySelectorAll('.slide-bg').forEach(img => img.addEventListener('error', () => {
      const plain = img.src.replace('/maxresdefault.jpg', '/hqdefault.jpg');
      img.src = plain !== img.src ? plain : './art/aurora.svg';
    }, {once: true}));
    play();
  }

  // Offline: swap each slide to its cached cover.
  function refreshCovers(root, byId, cover) {
    for (const img of root.querySelectorAll('.slide-bg')) {
      const v = byId.get(img.dataset.id);
      if (v && img.getAttribute('src') !== wide(cover(v))) img.src = wide(cover(v));
    }
  }

  function burst(x, y) {
    if (reduce.matches) return;
    const colors = ['#ffd166', '#ff8fab', '#7bdff2', '#b8f2a8', '#cdb4ff'];
    for (let i = 0; i < 14; i++) {
      const p = document.createElement('i');
      p.className = 'spark';
      p.textContent = ['✦', '★', '✧', '●'][i % 4];
      p.style.cssText = 'left:' + x + 'px;top:' + y + 'px;color:' + colors[i % colors.length];
      document.body.append(p);
      const angle = (Math.PI * 2 * i) / 14, dist = 50 + Math.random() * 60;
      p.animate([{transform: 'translate(-50%,-50%) scale(.4)', opacity: 1},
        {transform: 'translate(calc(-50% + ' + Math.cos(angle) * dist + 'px),calc(-50% + ' + Math.sin(angle) * dist + 'px)) scale(1.3) rotate(160deg)', opacity: 0}],
        {duration: 650 + Math.random() * 250, easing: 'cubic-bezier(.2,.8,.3,1)'}).onfinish = () => p.remove();
    }
  }
  document.addEventListener('click', e => {
    const target = e.target.closest?.('[data-play], .slide-arrow, .dot');
    if (!target) return;
    const r = target.getBoundingClientRect();
    burst(e.clientX || r.left + r.width / 2, e.clientY || r.top + r.height / 2);
  });

  // Welcome screen, once per browser session; any tap or key skips it.
  function splash() {
    try {
      if (sessionStorage.getItem('strand.splash')) { setTimeout(() => document.dispatchEvent(new Event('strand:welcome-done')), 300); return; }
      sessionStorage.setItem('strand.splash', '1');
    } catch {}
    const el = document.createElement('div');
    el.id = 'splash';
    el.setAttribute('role', 'presentation');
    el.innerHTML = '<div class="splash-sky" aria-hidden="true">' + ['🎈', 'بسم الله', '🌙', 'الحمد لله', '✨', '🌟', 'ما شاء الله', '🎈', 'سبحان الله', '⭐'].map(s => '<span' + (/[\u0600-\u06FF]/.test(s) ? ' class="word" lang="ar"' : '') + '>' + s + '</span>').join('') + '</div>' +
      '<div class="splash-card"><div class="splash-logo">≋</div><div class="splash-name">Strand <small>TV</small></div>' +
      '<p class="splash-hello" lang="ar" dir="rtl">السلام عليكم ورحمة الله وبركاته</p><p class="splash-sub">Welcome! Let’s watch, learn and have fun</p><div class="splash-bar"><i></i></div></div>';
    document.body.append(el);
    let done = false;
    const close = () => {
      if (done) return; done = true;
      removeEventListener('keydown', close, true);
      el.classList.add('leaving');
      setTimeout(() => { el.remove(); document.dispatchEvent(new Event('strand:welcome-done')); }, reduce.matches ? 0 : 450);
    };
    el.addEventListener('pointerdown', close);
    addEventListener('keydown', close, true);
    setTimeout(close, reduce.matches ? 900 : 2600);
  }
  splash();

  return {html, mount, refreshCovers};
})();
