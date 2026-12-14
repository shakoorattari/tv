'use strict';
// Fullscreen player. YouTube plays through the IFrame Player API with controls=0, so YouTube draws no
// control bar, pause overlay or end screen; our own controls drive it. Direct files use <video>.
const StrandPlayer = (() => {
  const COUNTDOWN = 5, HIDE_AFTER = 4000, SEEK_STEP = 10;
  const icon = d => '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + d + '"/></svg>';
  const icons = {
    play: icon('M8 5.5v13L18.5 12z'),
    pause: icon('M7 5h3.5v14H7zm6.5 0H17v14h-3.5z'),
    prev: icon('M6 5h2.5v14H6zm13 .5v13L9.5 12z'),
    next: icon('M15.5 5H18v14h-2.5zM5 5.5v13l9.5-6.5z'),
    close: icon('M6.4 5 5 6.4l5.6 5.6L5 17.6 6.4 19l5.6-5.6 5.6 5.6 1.4-1.4-5.6-5.6L19 6.4 17.6 5 12 10.6z'),
    repeat: icon('M7 7h10v3l4-4-4-4v3H5v6h2V7zm10 10H7v-3l-4 4 4 4v-3h12v-6h-2v4z'),
    full: icon('M7 14H5v5h5v-2H7v-3zm-2-4h2V7h3V5H5v5zm12 7h-3v2h5v-5h-2v3zM14 5v2h3v3h2V5h-5z'),
    exitFull: icon('M5 16h3v3h2v-5H5v2zm3-8H5v2h5V5H8v3zm6 11h2v-3h3v-2h-5v5zm2-11V5h-2v5h5V8h-3z'),
    later: icon('M17 3H7a2 2 0 0 0-2 2v16l7-3 7 3V5a2 2 0 0 0-2-2zm0 15-5-2.18L7 18V5h10v13z'),
    laterOn: icon('M17 3H7a2 2 0 0 0-2 2v16l7-3 7 3V5a2 2 0 0 0-2-2z'),
    moon: icon('M12.3 3a9 9 0 1 0 8.7 11.4A7 7 0 0 1 12.3 3z'),
    repeatOne: icon('M7 7h10v3l4-4-4-4v3H5v6h2V7zm10 10H7v-3l-4 4 4 4v-3h12v-6h-2v4zm-4-2V9h-1l-2 1v1h1.5v4H13z'),
  };
  const fmt = s => {
    s = Math.max(0, Math.floor(s || 0));
    const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), sec = String(s % 60).padStart(2, '0');
    return h ? h + ':' + String(m).padStart(2, '0') + ':' + sec : m + ':' + sec;
  };
  const kindOf = item => item.videoId || item.list ? 'youtube' : item.media ? 'file' : item.embed ? 'frame' : 'none';
  const pref = {
    get: () => { try { return localStorage.getItem('strand.captions') === 'on'; } catch { return false; } },
    set: on => { try { localStorage.setItem('strand.captions', on ? 'on' : 'off'); } catch {} },
    repeat: () => { try { return localStorage.getItem('strand.repeat') || 'off'; } catch { return 'off'; } },
    setRepeat: mode => { try { localStorage.setItem('strand.repeat', mode); } catch {} },
  };

  // Sleep timer: chosen in the player and kept while the player stays open, so it spans several videos.
  const SLEEP = [['off', 'Sleep timer'], [15, '15 min'], [30, '30 min'], [45, '45 min'], [60, '60 min'], ['end', 'After this video']];
  const sleep = {choice: 'off', until: 0};

  let api;
  function youtubeApi() {
    api ??= new Promise((resolve, reject) => {
      if (window.YT?.Player) return resolve(window.YT);
      const previous = window.onYouTubeIframeAPIReady;
      window.onYouTubeIframeAPIReady = () => { previous?.(); resolve(window.YT); };
      const script = document.createElement('script');
      script.src = 'https://www.youtube.com/iframe_api';
      script.onerror = () => { api = null; script.remove(); reject(Error('offline')); };
      document.head.append(script);
    });
    return api;
  }

  function youtube(host, emit) {
    const target = document.createElement('div');
    host.append(target);
    let player, item, destroyed = false, captions = false;
    // Auto-generated tracks are missing from the tracklist, so fall back to the viewer's language.
    const trackOf = p => {
      try { return p.getOption('captions', 'track')?.languageCode; } catch { return undefined; }
    };
    const hideCaptions = p => {
      p.setOption('captions', 'track', {});
      p.unloadModule('captions');
    };
    const syncCaptions = p => {
      if (!p.getOptions().includes('captions')) return;
      if (!captions) { if (trackOf(p)) hideCaptions(p); return; }
      if (trackOf(p)) return;
      const list = p.getOption('captions', 'tracklist') || [];
      p.setOption('captions', 'track', {languageCode: list[0]?.languageCode || navigator.language.split('-')[0] || 'en'});
    };
    const ready = youtubeApi().then(YT => new Promise(resolve => {
      if (destroyed) return;
      player = new YT.Player(target, {
        host: 'https://www.youtube-nocookie.com', width: '100%', height: '100%',
        playerVars: {autoplay: 1, controls: 0, disablekb: 1, fs: 0, iv_load_policy: 3, rel: 0, playsinline: 1, cc_load_policy: 0, origin: location.origin},
        events: {
          onReady: () => { player.getIframe().tabIndex = -1; resolve(player); },
          onStateChange: e => {
            if (e.data === 1) emit('playing');
            else if (e.data === 2) emit('paused');
            else if (e.data === 3) emit('buffering');
            else if (e.data === 0) {
              const list = player.getPlaylist();
              if (!item.list || !list || player.getPlaylistIndex() >= list.length - 1) emit('ended');
            }
          },
          onError: e => emit('error', e.data),
          onAutoplayBlocked: () => emit('blocked'),
          // YouTube turns captions on by itself for some videos; keep them matching the CC button.
          onApiChange: () => syncCaptions(player),
        },
      });
    }), () => emit('error', 'offline'));
    return {
      kind: 'youtube',
      load(next) {
        item = next;
        ready.then(p => { if (!p) return; if (next.list) p.loadPlaylist({list: next.list, listType: 'playlist'}); else p.loadVideoById(next.videoId); });
      },
      play: () => player?.playVideo(),
      pause: () => player?.pauseVideo(),
      seek: t => player?.seekTo(t, true),
      time: () => player?.getCurrentTime?.() || 0,
      duration: () => player?.getDuration?.() || 0,
      captions(on) {
        captions = on;
        ready.then(p => {
          if (!p) return;
          if (!on) return hideCaptions(p);
          p.loadModule('captions');
          syncCaptions(p);
        });
      },
      destroy() { destroyed = true; ready.then(p => p?.destroy()); host.replaceChildren(); },
    };
  }

  function webFile(host, emit) {
    const video = document.createElement('video');
    video.playsInline = true;
    video.preload = 'auto';
    video.tabIndex = -1;
    host.append(video);
    video.addEventListener('playing', () => emit('playing'));
    video.addEventListener('pause', () => { if (!video.ended) emit('paused'); });
    video.addEventListener('waiting', () => emit('buffering'));
    video.addEventListener('ended', () => emit('ended'));
    video.addEventListener('error', () => emit('error', 'file'));
    const play = () => video.play().catch(err => { if (err.name === 'NotAllowedError') emit('blocked'); });
    return {
      kind: 'file',
      load(next) { video.src = next.media; play(); },
      play,
      pause: () => video.pause(),
      seek: t => { video.currentTime = t; },
      time: () => video.currentTime || 0,
      duration: () => Number.isFinite(video.duration) ? video.duration : 0,
      captions() {},
      stop() { video.pause(); video.removeAttribute('src'); video.load(); },
      destroy() { host.replaceChildren(); video.removeAttribute('src'); video.load(); },
    };
  }

  // The Android app plays direct https files in a native Media3 player (hardware decoding, remote and gamepad
  // controls). Files saved for offline use come from the page's own cache, so those stay in the web player.
  const nativeOk = item => !!window.StrandNative && /^https:\/\//.test(item.media || '');
  function nativeFile(emit) {
    const send = message => window.StrandNative.postMessage(JSON.stringify(message));
    let url = '', title = '', at = 0, length = 0, open = false;
    window.strandNativeEvent = (name, t, d) => {
      if (Number.isFinite(t)) at = t;
      if (d > 0) length = d;
      if (name === 'tick') return;
      if (name === 'playing') { open = true; emit('playing'); }
      else if (name === 'buffering') emit('buffering');
      else if (name === 'paused') emit('paused');
      else if (name === 'ended') { open = false; emit('ended'); }
      else if (name === 'closed') { open = false; emit('paused'); }
      else if (name === 'error') { open = false; emit('error', 'file'); }
    };
    const start = () => send({cmd: 'play', url, title, position: at});
    return {
      load(next) { url = next.media; title = next.title; at = 0; length = 0; start(); },
      play() { if (open) send({cmd: 'resume'}); else start(); },
      // A web-side pause (sleep timer, screen-time limit) closes the native screen so the web page shows its own message.
      pause() { if (open) send({cmd: 'close'}); },
      seek(t) { at = t; if (open) send({cmd: 'seek', position: t}); },
      time: () => at,
      duration: () => length,
      stop() { if (open) send({cmd: 'close'}); open = false; },
    };
  }

  function file(host, emit) {
    const web = webFile(host, emit);
    let native = null, active = web, current = null, fellBack = false;
    // If the native player can't open a file, the web player gets one try before the viewer sees an error.
    const nativeEmit = (event, data) => {
      if (event === 'error' && active !== web && !fellBack) { fellBack = true; active = web; return web.load(current); }
      emit(event, data);
    };
    return {
      kind: 'file',
      load(next) {
        current = next;
        fellBack = false;
        const target = nativeOk(next) ? (native ??= nativeFile(nativeEmit)) : web;
        if (target !== active) { active.stop?.(); active = target; }
        active.load(next);
      },
      play: () => active.play(),
      pause: () => active.pause(),
      seek: t => active.seek(t),
      time: () => active.time(),
      duration: () => active.duration(),
      captions() {},
      destroy() { native?.stop(); delete window.strandNativeEvent; web.destroy(); },
    };
  }

  // Embeds without a player API (Google Drive): the provider's own controls stay interactive.
  function frame(host, emit) {
    const el = document.createElement('iframe');
    el.allow = 'autoplay; fullscreen; encrypted-media';
    el.allowFullscreen = true;
    el.referrerPolicy = 'strict-origin-when-cross-origin';
    el.addEventListener('load', () => emit('playing'));
    host.append(el);
    return {
      kind: 'frame',
      load(next) { el.title = next.title; el.src = next.embed; },
      play() {}, pause() {}, seek() {}, captions() {},
      time: () => 0, duration: () => 0,
      destroy() { host.replaceChildren(); },
    };
  }

  const adapters = {youtube, file, frame};
  let session = null;

  function create(items, all, start, label, onClose, onPlay, askParent) {
    const root = document.createElement('div');
    root.id = 'fs-player';
    root.className = 'sp';
    root.tabIndex = -1;
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-label', 'Video player');
    root.innerHTML =
      '<img class="sp-poster" alt=""><div class="sp-stage"></div><div class="sp-spinner" aria-hidden="true"></div>' +
      '<div class="sp-chrome"><button class="sp-btn sp-close" aria-label="Close player">' + icons.close + '</button>' +
      '<div class="sp-bottom"><div class="eyebrow sp-meta"></div><h2 class="sp-title"></h2>' +
      '<div class="sp-timeline"><span class="sp-time">0:00</span><div class="sp-seek" role="slider" tabindex="0" aria-label="Seek" aria-valuemin="0">' +
      '<div class="sp-seek-track"><div class="sp-seek-fill"></div></div></div><span class="sp-duration">0:00</span></div>' +
      '<div class="sp-controls"><button class="sp-btn sp-prev" aria-label="Previous video">' + icons.prev + '</button>' +
      '<button class="sp-btn sp-play" aria-label="Play">' + icons.play + '</button>' +
      '<button class="sp-btn sp-next" aria-label="Next video">' + icons.next + '</button><span class="sp-gap"></span>' +
      '<button class="sp-btn sp-later" aria-pressed="false"></button><button class="sp-btn sp-sleep"></button>' +
      '<button class="sp-btn sp-repeat"></button>' +
      '<button class="sp-btn sp-cc" aria-label="Captions" aria-pressed="false"><span>CC</span></button>' +
      '<button class="sp-btn sp-full"></button></div>' +
      '<div class="sp-queue" aria-label="Videos in this list"></div></div></div>' +
      '<section class="sp-panel" hidden><img class="sp-panel-art" alt=""><div class="sp-panel-body">' +
      '<div class="eyebrow sp-kicker"></div><h2 class="sp-panel-title"></h2><p class="sp-panel-text"></p>' +
      '<div class="sp-count" hidden><div class="sp-count-bar"><div></div></div><p class="sp-count-text" aria-live="polite"></p></div>' +
      '<div class="actions sp-actions"></div></div></section>';
    const q = s => root.querySelector(s);
    const ui = {
      poster: q('.sp-poster'), stage: q('.sp-stage'), chrome: q('.sp-chrome'), close: q('.sp-close'), meta: q('.sp-meta'),
      title: q('.sp-title'), prev: q('.sp-prev'), play: q('.sp-play'), next: q('.sp-next'), time: q('.sp-time'),
      seek: q('.sp-seek'), fill: q('.sp-seek-fill'), duration: q('.sp-duration'), cc: q('.sp-cc'), repeat: q('.sp-repeat'),
      full: q('.sp-full'), later: q('.sp-later'), sleep: q('.sp-sleep'),
      queue: q('.sp-queue'),
      panel: q('.sp-panel'), panelArt: q('.sp-panel-art'), kicker: q('.sp-kicker'), panelTitle: q('.sp-panel-title'),
      panelText: q('.sp-panel-text'), count: q('.sp-count'), countBar: q('.sp-count-bar div'), countText: q('.sp-count-text'),
      actions: q('.sp-actions'),
    };
    // "Category" repeats the list the viewer opened; "All titles" swaps the queue for the whole library.
    const lists = {list: items, all};
    const sameLists = all.length === items.length && all.every((v, i) => v.id === items[i].id);
    const modes = sameLists ? ['off', 'one', 'all'] : ['off', 'one', 'list', 'all'];
    let repeat = modes.includes(pref.repeat()) ? pref.repeat() : sameLists && pref.repeat() === 'list' ? 'all' : 'off';
    let queue = lists[repeat === 'all' ? 'all' : 'list'], cards = [], item = items[start];
    let index = queue.findIndex(v => v.id === item.id), adapter = null, started = false, uiOn = false, disposed = false;
    let pendingSeek = null, held = null, captions = pref.get(), pointer = 'mouse', generation = 0;
    const timers = {};
    // Portrait shows the video on top with controls and Up next below, always visible, like YouTube.
    const tall = matchMedia('(orientation: portrait)');
    const app = window.StrandApp;
    const setLandscape = enabled => {
      if (app.postMessage) app.postMessage(enabled ? 'landscape' : 'auto');
      else app.setLandscape(enabled); // Older installed APKs still use the original bridge.
    };
    let forcedLandscape = false;
    const state = () => root.dataset.state;
    const setState = s => { root.dataset.state = s; publish(); };
    const background = [...document.body.children].filter(n => !n.inert && n.id !== 'status' && n.tagName !== 'DIALOG');

    // Late events from a torn-down adapter (a <video> erroring as its source is cleared) must be ignored.
    function drop() {
      generation += 1;
      adapter?.destroy();
      adapter = null;
    }

    const wraps = () => repeat === 'list' || repeat === 'all';

    function nextPlayable(from) {
      for (let i = from + 1; i < queue.length; i++) if (kindOf(queue[i]) !== 'none') return i;
      if (wraps()) for (let i = 0; i <= from && i < queue.length; i++) if (kindOf(queue[i]) !== 'none') return i;
      return -1;
    }

    function previousPlayable(from) {
      for (let i = from - 1; i >= 0; i--) if (kindOf(queue[i]) !== 'none') return i;
      if (wraps()) for (let i = queue.length - 1; i > from; i--) if (kindOf(queue[i]) !== 'none') return i;
      return -1;
    }

    function useList(name) {
      queue = lists[name];
      index = queue.findIndex(v => v.id === item.id);
      cards = queue.map((entry, i) => {
        const card = document.createElement('button');
        card.className = 'sp-card';
        card.dataset.index = i;
        // The art sits in a frame, so the "now playing" ring and badge draw above the image.
        const art = document.createElement('span');
        art.className = 'sp-card-art';
        const img = document.createElement('img');
        img.alt = '';
        img.loading = 'lazy';
        img.src = entry.poster;
        const now = document.createElement('span');
        now.className = 'sp-now';
        now.innerHTML = '<span class="sp-eq" aria-hidden="true"><i></i><i></i><i></i></span>Now playing';
        art.append(img, now);
        const name = document.createElement('span');
        name.className = 'sp-card-title';
        name.textContent = entry.title;
        card.append(art, name);
        return card;
      });
      ui.queue.replaceChildren(...cards);
    }

    // Shows where the current video sits in the queue; it can be outside it after switching away from "All titles".
    function mark() {
      ui.meta.textContent = (queue === lists.all ? 'All titles' : label) + (index < 0 ? '' : ' · ' + (index + 1) + ' of ' + queue.length);
      ui.next.disabled = nextPlayable(index) < 0;
      // aria-current must be "true": an empty value reads as "not current" to screen readers.
      cards.forEach((card, n) => { if (n === index) card.setAttribute('aria-current', 'true'); else card.removeAttribute('aria-current'); });
      const card = cards[index];
      if (!card) return;
      // Glide to the playing card, centred, except on first open (no motion before the viewer sees the row).
      const left = card.offsetLeft - (ui.queue.clientWidth - card.offsetWidth) / 2;
      const smooth = ui.queue.dataset.placed && !matchMedia('(prefers-reduced-motion: reduce)').matches;
      ui.queue.scrollTo({left, behavior: smooth ? 'smooth' : 'auto'});
      ui.queue.dataset.placed = '1';
    }

    function setRepeat(mode) {
      repeat = mode;
      const name = mode === 'all' ? 'all' : 'list';
      if (lists[name] !== queue) useList(name);
      mark();
      const text = {off: 'Repeat off', one: 'This video', list: label, all: 'All titles'}[mode];
      ui.repeat.innerHTML = (mode === 'one' ? icons.repeatOne : icons.repeat) + '<span></span>';
      ui.repeat.lastChild.textContent = text;
      ui.repeat.setAttribute('aria-label', mode === 'off' ? 'Repeat off' : 'Repeat: ' + text);
      ui.repeat.setAttribute('aria-pressed', String(mode !== 'off'));
    }

    // Lock screen, Bluetooth/car controls (Android Auto, CarPlay Now Playing) and the Android app's car service all
    // read this. Cars show title, artwork and transport buttons only; they never draw the video.
    const media = navigator.mediaSession || null, car = window.StrandMedia || null;
    const absolute = src => { try { return new URL(src, location.href).href; } catch { return ''; } };
    function publish(meta) {
      if (disposed) return;
      const s = state(), playing = s === 'playing' || s === 'buffering';
      const d = s === 'loading' ? 0 : adapter?.duration() || 0, t = s === 'loading' ? 0 : Math.min(adapter?.time() || 0, d || Infinity);
      if (media) {
        if (meta) {
          const art = absolute(item.poster);
          media.metadata = new MediaMetadata({title: item.title, artist: 'Strand TV',
            album: queue === lists.all ? 'All titles' : label || 'Strand TV', artwork: art && !art.startsWith('data:') ? [{src: art}] : []});
        }
        media.playbackState = s === 'loading' || s === 'ended' ? 'none' : playing ? 'playing' : 'paused';
        try { if (d && Number.isFinite(t)) media.setPositionState({duration: d, position: t, playbackRate: 1}); } catch { /* unsupported */ }
      }
      car?.postMessage(JSON.stringify({title: item.title, album: queue === lists.all ? 'All titles' : label || 'Strand TV',
        art: absolute(item.poster), state: s, playing, position: Math.round(t * 1000), duration: Math.round(d * 1000),
        hasNext: nextPlayable(index) >= 0, hasPrevious: previousPlayable(index) >= 0 || t > 5}));
    }
    const commands = {
      play: () => adapter?.play(), pause: () => adapter?.pause(), next: () => next(), previous: () => prev(),
      seek: t => { if (started && adapter?.duration()) seekTo(Math.max(0, Math.min(adapter.duration() - 1, Number(t) || 0))); },
      forward: () => seekBy(SEEK_STEP), rewind: () => seekBy(-SEEK_STEP),
    };
    function bindMedia() {
      window.strandMediaCommand = (name, value) => { if (!disposed && ui.panel.hidden) commands[name]?.(value); };
      if (!media) return;
      const set = (action, fn) => { try { media.setActionHandler(action, fn); } catch { /* action unsupported */ } };
      set('play', commands.play); set('pause', commands.pause);
      set('previoustrack', commands.previous); set('nexttrack', commands.next);
      set('seekbackward', commands.rewind); set('seekforward', commands.forward);
      set('seekto', d => commands.seek(d.seekTime));
    }
    function unbindMedia() {
      delete window.strandMediaCommand;
      car?.postMessage(JSON.stringify({state: 'none'}));
      if (!media) return;
      for (const a of ['play', 'pause', 'previoustrack', 'nexttrack', 'seekbackward', 'seekforward', 'seekto']) {
        try { media.setActionHandler(a, null); } catch { /* action unsupported */ }
      }
      media.playbackState = 'none';
      media.metadata = null;
    }

    function load(i) {
      index = i;
      item = queue[i];
      const kind = kindOf(item);
      clearInterval(timers.count);
      clearTimeout(timers.watch);
      pendingSeek = held = null;
      started = false;
      ui.panel.hidden = true;
      rest();
      setState('loading');
      root.dataset.kind = kind;
      ui.poster.src = item.poster;
      ui.title.textContent = item.title;
      setPlayIcon(false);
      mark();
      publish(true);
      updateLater();
      if (Care.time.exceeded()) {
        drop();
        return rest('limit');
      }
      if (kind === 'none') {
        drop();
        return message(item);
      }
      if (adapter?.kind !== kind || kind === 'frame') {
        drop();
        const id = generation;
        adapter = adapters[kind](ui.stage, (event, data) => { if (!disposed && id === generation) handle(event, data); });
      }
      adapter.load(item);
      adapter.captions(captions);
      timers.watch = setTimeout(() => { if (!started && state() === 'loading') blocked(); }, 12000);
    }

    // Treated like a fresh start so YouTube's end screen stays hidden until playback resumes.
    function replay() {
      if (item.list && index >= 0) return load(index);
      started = false;
      setState('loading');
      adapter.seek(0);
      adapter.play();
      timers.watch = setTimeout(() => { if (!started && state() === 'loading') blocked(); }, 12000);
    }

    function handle(event, data) {
      if (event === 'playing' && !started) {
        onPlay?.(item);
        const at = adapter?.kind === 'frame' || item.live ? 0 : Care.resume.get(item.id);
        if (at) seekTo(at);
      }
      if (!ui.panel.hidden && event !== 'error') return;
      if (event === 'playing') {
        started = true;
        clearTimeout(timers.watch);
        setState('playing');
        setPlayIcon(true);
        scheduleHide();
      } else if (event === 'paused' && started) {
        saveResume();
        setState('paused');
        setPlayIcon(false);
        showUi();
      } else if (event === 'buffering' && started) {
        setState('buffering');
      } else if (event === 'blocked') {
        blocked();
      } else if (event === 'ended' && started) {
        ended();
      } else if (event === 'error') {
        failed(data);
      }
    }

    function blocked() {
      setState('blocked');
      setPlayIcon(false);
      showUi(ui.play);
    }

    function ended() {
      Care.resume.clear(item.id);
      if (sleep.choice === 'end') return rest('sleep');
      const next = nextPlayable(index);
      if (repeat === 'one' || next === index) return replay();
      setState('ended');
      setPlayIcon(false);
      if (next < 0) {
        return panel({art: item.poster, kicker: 'That’s everything in this list', title: queue === lists.all ? 'All titles' : label,
          actions: [['Start list again', () => load(Math.max(0, nextPlayable(-1)))], ['Close', close]]});
      }
      const upcoming = queue[next];
      panel({art: upcoming.poster, kicker: 'Up next', title: upcoming.title, text: upcoming.description, countdown: next,
        actions: [['▶  Play now', () => load(next)], ['Cancel', cancel]]});
    }

    function failed(code) {
      started = false;
      if (code === 100 && item.id) Care.dead.add(item.id);
      clearTimeout(timers.watch);
      setState('ended');
      // With repeat on, a lone broken video would otherwise retry itself forever.
      const found = nextPlayable(index), next = found === index ? -1 : found;
      const text = code === 101 || code === 150 ? 'The owner doesn’t allow this video to be played outside YouTube.'
        : code === 100 ? 'This video is private or no longer available.'
        : code === 'offline' ? 'YouTube couldn’t be reached. Check the internet connection.'
        : 'Something went wrong while loading this video.' + (typeof code === 'number' ? ' (YouTube error ' + code + ')' : '');
      const fallback = item.live ? [['Open on YouTube ↗', item.url]] : [];
      panel({art: item.poster, kicker: 'Can’t play this video', title: item.title, text, countdown: next < 0 ? null : next,
        actions: next < 0 ? [['Try again', () => load(index)], ...fallback, ['Close', close]] : [['Play next', () => load(next)], ['Close', close]]});
    }

    function saveResume() {
      if (started && !item.live && adapter?.duration()) Care.resume.save(item.id, adapter.time(), adapter.duration());
    }

    function updateLater() {
      const on = Care.later.has(item.id);
      ui.later.innerHTML = on ? icons.laterOn : icons.later;
      ui.later.setAttribute('aria-pressed', String(on));
      ui.later.setAttribute('aria-label', on ? 'Remove from Watch later' : 'Save to Watch later');
      ui.later.title = on ? 'Saved to Watch later' : 'Watch later';
    }

    function setSleep(choice) {
      sleep.choice = choice;
      sleep.until = typeof choice === 'number' ? Date.now() + choice * 60000 : 0;
      const label = SLEEP.find(([c]) => c === choice)[1];
      ui.sleep.innerHTML = icons.moon + '<span></span>';
      ui.sleep.lastChild.textContent = label;
      ui.sleep.setAttribute('aria-label', choice === 'off' ? 'Sleep timer off' : 'Sleep timer: ' + label);
      ui.sleep.setAttribute('aria-pressed', String(choice !== 'off'));
    }

    // Time is up, either the day's allowance or the sleep timer. Playing stops until a parent or the child decides.
    function rest(why) {
      setState('ended');
      setPlayIcon(false);
      if (why === 'limit') {
        return panel({art: item.poster, kicker: 'Screen time', title: 'Time to rest 🌙', text: 'Today’s watching time is up. See you tomorrow, in shaa Allah!',
          actions: [['Ask a parent for 15 more minutes', moreTime], ['Close', close]]});
      }
      sleep.choice = 'off';
      sleep.until = 0;
      setSleep('off');
      panel({art: item.poster, kicker: 'Sleep timer', title: 'Time to rest 🌙', text: 'Strand TV paused. Sweet dreams!',
        actions: [['Close', close], ['Keep watching', () => { ui.panel.hidden = true; load(index); }]]});
    }

    async function moreTime() {
      if (!askParent || !await askParent()) return;
      Care.time.grant(15);
      ui.panel.hidden = true;
      load(index);
    }

    // Once a second: counts today's screen time, saves the resume point, and fires the limit and sleep timer.
    let lastBeat = performance.now(), lastSave = lastBeat;
    function beat() {
      const now = performance.now(), seconds = Math.min(1, (now - lastBeat) / 1000);
      lastBeat = now;
      if (state() !== 'playing' || !ui.panel.hidden) return;
      Care.time.add(seconds);
      if (Care.time.exceeded()) { adapter?.pause(); return rest('limit'); }
      if (sleep.until && Date.now() >= sleep.until) { adapter?.pause(); return rest('sleep'); }
      if (now - lastSave > 5000) { lastSave = now; saveResume(); }
    }

    function message(entry) {
      setState('ended');
      const next = nextPlayable(index), actions = [['Open link ↗', entry.url]];
      if (next >= 0 && next !== index) actions.push(['Play next', () => load(next)]);
      actions.push(['Close', close]);
      panel({art: entry.poster, kicker: 'Opens on the provider’s website', title: entry.title, text: entry.description, actions});
    }

    function panel({art, kicker, title, text = '', countdown = null, actions}) {
      clearInterval(timers.count);
      hideUi(true);
      ui.panelArt.src = art;
      ui.kicker.textContent = kicker;
      ui.panelTitle.textContent = title;
      ui.panelText.textContent = text;
      ui.panelText.hidden = !text;
      ui.actions.replaceChildren(...actions.map(([name, run], n) => {
        const el = document.createElement(typeof run === 'string' ? 'a' : 'button');
        el.textContent = name;
        if (n === 0) el.className = 'primary';
        if (typeof run === 'string') Object.assign(el, {href: run, target: '_blank', rel: 'noopener noreferrer', className: 'button primary'});
        else el.onclick = run;
        return el;
      }));
      ui.count.hidden = countdown === null;
      ui.panel.hidden = false;
      ui.actions.firstElementChild.focus({preventScroll: true});
      if (countdown === null) return;
      let left = COUNTDOWN;
      ui.countBar.style.animation = 'none';
      void ui.countBar.offsetWidth;
      ui.countBar.style.animation = '';
      ui.countText.textContent = 'Starting in ' + left + ' seconds';
      timers.count = setInterval(() => {
        left -= 1;
        if (left > 0) ui.countText.textContent = 'Starting in ' + left + (left === 1 ? ' second' : ' seconds');
        else load(countdown);
      }, 1000);
    }

    function cancel() {
      clearInterval(timers.count);
      ui.panel.hidden = true;
      showUi(ui.play);
    }

    function setPlayIcon(playing) {
      ui.play.innerHTML = playing ? icons.pause : icons.play;
      ui.play.setAttribute('aria-label', playing ? 'Pause' : 'Play');
    }

    function showUi(focus) {
      if (!ui.panel.hidden) return;
      uiOn = true;
      root.classList.add('ui-on');
      ui.chrome.inert = false;
      if (focus) focus.focus({preventScroll: true});
      tick();
      scheduleHide();
    }

    function hideUi(force) {
      if (tall.matches && !force) return;
      clearTimeout(timers.hide);
      if (root.contains(document.activeElement)) root.focus({preventScroll: true});
      uiOn = false;
      root.classList.remove('ui-on');
      ui.chrome.inert = true;
    }

    function scheduleHide() {
      clearTimeout(timers.hide);
      if (uiOn && state() === 'playing' && !tall.matches) timers.hide = setTimeout(hideUi, HIDE_AFTER);
    }

    function rest() {
      if (tall.matches) showUi(); else hideUi();
    }

    function fullScreen() {
      return app ? forcedLandscape : !!document.fullscreenElement;
    }

    function updateFull() {
      // In the app the button rotates the phone; in a browser it uses the Fullscreen API.
      ui.full.hidden = app ? !(tall.matches || forcedLandscape) : !document.fullscreenEnabled;
      ui.full.innerHTML = fullScreen() ? icons.exitFull : icons.full;
      ui.full.setAttribute('aria-label', fullScreen() ? 'Exit full screen' : 'Full screen');
    }

    function toggleFull() {
      if (app) {
        forcedLandscape = !forcedLandscape;
        setLandscape(forcedLandscape);
        return updateFull();
      }
      if (document.fullscreenElement) return void document.exitFullscreen().catch(() => {});
      root.requestFullscreen?.().then(() => screen.orientation?.lock?.('landscape')).catch(() => {});
    }

    function turned() {
      updateFull();
      if (ui.panel.hidden) showUi();
    }

    function tick() {
      const d = adapter?.duration() || 0;
      if (held && (performance.now() - held.at > 1500 || Math.abs((adapter?.time() || 0) - held.t) < 1.5)) held = null;
      const t = pendingSeek ?? held?.t ?? adapter?.time() ?? 0;
      ui.time.textContent = fmt(t);
      ui.duration.textContent = fmt(d);
      ui.fill.style.transform = 'scaleX(' + (d ? Math.min(1, t / d) : 0) + ')';
      ui.seek.setAttribute('aria-valuemax', Math.round(d));
      ui.seek.setAttribute('aria-valuenow', Math.round(t));
      ui.seek.setAttribute('aria-valuetext', fmt(t) + ' of ' + fmt(d));
    }

    function seekTo(t) {
      adapter.seek(t);
      held = {t, at: performance.now()};
      pendingSeek = null;
      tick();
      publish();
    }

    // Repeated remote presses are batched into one seek; each YouTube seek briefly shows its title.
    function seekBy(delta) {
      const d = adapter?.duration();
      if (!d || !started || state() === 'ended') return;
      pendingSeek = Math.max(0, Math.min(d - 1, (pendingSeek ?? held?.t ?? adapter.time()) + delta));
      tick();
      clearTimeout(timers.seek);
      timers.seek = setTimeout(() => seekTo(pendingSeek), 450);
    }

    function togglePlay() {
      if (!adapter) return;
      if (started && (state() === 'playing' || state() === 'buffering')) adapter.pause();
      else adapter.play();
    }

    function prev() {
      if (started && adapter.time() > 5) return seekTo(0);
      const i = previousPlayable(index);
      if (i >= 0) return load(i);
      if (started) seekTo(0);
    }

    function next() {
      const i = nextPlayable(index);
      if (i === index) replay();
      else if (i >= 0) load(i);
    }

    function setCaptions(on) {
      captions = on;
      pref.set(on);
      ui.cc.setAttribute('aria-pressed', String(on));
      adapter?.captions(on);
    }

    function onKey(e) {
      if (!root.isConnected) return close();
      const k = e.key, active = document.activeElement;
      const stop = () => { e.preventDefault(); e.stopImmediatePropagation(); };
      if (k === 'Escape' || k === 'GoBack' || k === 'BrowserBack') {
        // In the Android app the activity owns Back (via strandBack); handling it here too would take two steps at once.
        if (/StrandTVApp\//.test(navigator.userAgent)) return;
        stop(); return close();
      }
      if (!ui.panel.hidden) return;
      if (k === 'MediaPlayPause') { stop(); togglePlay(); return showUi(); }
      if (k === 'MediaPlay') { stop(); return adapter?.play(); }
      if (k === 'MediaPause') { stop(); return adapter?.pause(); }
      if (k === 'MediaTrackNext') { stop(); return next(); }
      if (k === 'MediaTrackPrevious') { stop(); return prev(); }
      if (k === 'MediaFastForward' || k === 'MediaRewind') { stop(); showUi(ui.seek); return seekBy(k === 'MediaRewind' ? -SEEK_STEP : SEEK_STEP); }
      const horizontal = k === 'ArrowLeft' || k === 'ArrowRight', arrow = horizontal || k === 'ArrowUp' || k === 'ArrowDown';
      if (!uiOn) {
        if (horizontal && started && adapter?.duration()) { stop(); showUi(ui.seek); return seekBy(k === 'ArrowLeft' ? -SEEK_STEP : SEEK_STEP); }
        if (k === ' ') { stop(); togglePlay(); return showUi(ui.play); }
        if (arrow || k === 'Enter') { stop(); showUi(ui.play); }
        return;
      }
      scheduleHide();
      if (active === ui.seek && horizontal) { stop(); return seekBy(k === 'ArrowLeft' ? -SEEK_STEP : SEEK_STEP); }
      if (active === ui.seek && (k === 'Enter' || k === ' ')) { stop(); return togglePlay(); }
      if (active === ui.seek && k === 'ArrowDown') { stop(); return ui.play.focus({preventScroll: true}); }
      if ((active === root || !root.contains(active)) && (arrow || k === 'Enter')) { stop(); return ui.play.focus({preventScroll: true}); }
      if (k === ' ' && active.tagName !== 'BUTTON') { stop(); togglePlay(); }
    }

    root.addEventListener('pointerdown', e => { pointer = e.pointerType; }, true);
    root.addEventListener('pointermove', e => { if (e.pointerType === 'mouse' && (e.movementX || e.movementY)) showUi(); });
    root.addEventListener('click', e => {
      if (e.target.closest('button, a, .sp-seek, .sp-queue, .sp-panel')) return;
      if (pointer === 'mouse' || tall.matches) { togglePlay(); return showUi(); }
      // YouTube's touch embed draws its own ▶ while paused, so a tap there should resume.
      if (state() === 'paused' || state() === 'blocked') return togglePlay();
      if (uiOn && state() === 'playing') hideUi(); else showUi();
    });
    ui.close.onclick = close;
    ui.play.onclick = togglePlay;
    ui.prev.onclick = prev;
    ui.next.onclick = next;
    ui.cc.onclick = () => setCaptions(!captions);
    ui.later.onclick = () => { Care.later.toggle(item.id); updateLater(); };
    ui.sleep.onclick = () => setSleep(SLEEP[(SLEEP.findIndex(([c]) => c === sleep.choice) + 1) % SLEEP.length][0]);
    ui.full.onclick = toggleFull;
    tall.addEventListener('change', turned);
    document.addEventListener('fullscreenchange', updateFull);
    ui.repeat.onclick = () => {
      const mode = modes[(modes.indexOf(repeat) + 1) % modes.length];
      pref.setRepeat(mode);
      setRepeat(mode);
    };
    ui.queue.onclick = e => {
      const card = e.target.closest('.sp-card');
      if (!card) return;
      const i = Number(card.dataset.index);
      if (i !== index) load(i);
      else if (state() !== 'playing') togglePlay();
    };
    ui.seek.addEventListener('pointerdown', e => {
      const d = adapter?.duration();
      if (!d || !started) return;
      const at = ev => {
        const r = ui.seek.getBoundingClientRect();
        return Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width)) * d;
      };
      const move = ev => { pendingSeek = at(ev); tick(); scheduleHide(); };
      const up = ev => {
        for (const [type, fn] of [['pointermove', move], ['pointerup', up], ['pointercancel', up]]) ui.seek.removeEventListener(type, fn);
        if (ev.type === 'pointerup') seekTo(at(ev)); else { pendingSeek = null; tick(); }
      };
      ui.seek.setPointerCapture(e.pointerId);
      move(e);
      ui.seek.addEventListener('pointermove', move);
      ui.seek.addEventListener('pointerup', up);
      ui.seek.addEventListener('pointercancel', up);
    });

    function close() {
      if (disposed) return;
      disposed = true;
      clearInterval(timers.count);
      clearInterval(timers.tick);
      clearTimeout(timers.hide);
      clearTimeout(timers.watch);
      clearTimeout(timers.seek);
      window.removeEventListener('keydown', onKey, true);
      tall.removeEventListener('change', turned);
      document.removeEventListener('fullscreenchange', updateFull);
      saveResume();
      Care.time.flush();
      sleep.choice = 'off';
      sleep.until = 0;
      unbindMedia();
      if (forcedLandscape) setLandscape(false);
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
      adapter?.destroy();
      root.remove();
      background.forEach(n => { n.inert = false; });
      document.documentElement.classList.remove('sp-open');
      if (session === self) session = null;
      onClose?.(item.id);
    }

    const self = {close};
    ui.cc.setAttribute('aria-pressed', String(captions));
    useList(repeat === 'all' ? 'all' : 'list');
    setRepeat(repeat);
    updateFull();
    setSleep(sleep.choice);
    background.forEach(n => { n.inert = true; });
    document.documentElement.classList.add('sp-open');
    document.body.append(root);
    window.addEventListener('keydown', onKey, true);
    bindMedia();
    // Also notices removal by older app builds, whose Back button deletes #fs-player directly.
    timers.tick = setInterval(() => { if (!root.isConnected) close(); else { if (uiOn) tick(); beat(); } }, 250);
    root.focus({preventScroll: true});
    load(index);
    return self;
  }

  return {
    open({items, all = items, index = 0, label = '', onClose, onPlay, askParent}) {
      session?.close();
      session = create(items, all, index, label, onClose, onPlay, askParent);
    },
    close: () => session?.close(),
    isOpen: () => !!session,
  };
})();
