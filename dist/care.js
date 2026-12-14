'use strict';
// Family tools that live on this device: resume points, Watch later, hidden dead videos, daily screen-time limits
// and the parent PIN that guards them. Everything is stored per viewer profile in localStorage.
const Care = (() => {
  const read = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } };
  const write = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch {} };
  const profile = () => String(read('strand.profiles.v1', {}).active || 'guest');
  const today = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  const scoped = (key, fn) => { const all = read(key, {}), mine = all[profile()] ?? null; const next = fn(mine); all[profile()] = next; write(key, all); return next; };

  // Resume: remembers where a video stopped. Near the start or the end it forgets, so finished videos start over.
  const RESUME = 'strand.resume.v1', RESUME_MAX = 80, MIN_AT = 15, TAIL = 20;
  const resume = {
    get(id) {
      const entry = (read(RESUME, {})[profile()] || {})[id];
      return Array.isArray(entry) && entry[0] >= MIN_AT ? entry[0] : 0;
    },
    save(id, t, d) {
      if (!id || !Number.isFinite(t) || !Number.isFinite(d) || d <= 0) return;
      if (t < MIN_AT || t > d - TAIL) return resume.clear(id);
      scoped(RESUME, mine => {
        const next = {...(mine || {}), [id]: [Math.floor(t), Math.floor(d), Date.now()]};
        const keep = Object.entries(next).sort((a, b) => b[1][2] - a[1][2]).slice(0, RESUME_MAX);
        return Object.fromEntries(keep);
      });
    },
    clear(id) { scoped(RESUME, mine => { const next = {...(mine || {})}; delete next[id]; return next; }); },
    clearAll() { write(RESUME, {}); },
  };

  // Watch later: a short list, newest first.
  const LATER = 'strand.later.v1', LATER_MAX = 100;
  const later = {
    ids: () => (read(LATER, {})[profile()] || []).filter(x => typeof x === 'string'),
    has: id => later.ids().includes(id),
    toggle(id) {
      const had = later.has(id);
      scoped(LATER, () => (had ? later.ids().filter(x => x !== id) : [id, ...later.ids()]).slice(0, LATER_MAX));
      return !had;
    },
  };

  // Videos YouTube says are removed or private. Hidden on this device so a child never lands on a dead title.
  const DEAD = 'strand.dead.v1';
  const dead = {
    has: id => read(DEAD, []).includes(id),
    add(id) { const list = read(DEAD, []); if (!list.includes(id)) write(DEAD, [...list, id].slice(-500)); },
    clear() { write(DEAD, []); },
  };

  // Screen time: seconds played today, plus any extra minutes a parent granted.
  const TIME = 'strand.time.v1', LIMITS = 'strand.limits.v1';
  let pending = 0;
  const record = () => { const mine = read(TIME, {})[profile()]; return mine && mine.day === today() ? mine : {day: today(), s: 0, bonus: 0}; };
  const time = {
    limit: (id = profile()) => Number(read(LIMITS, {})[id]) || 0,
    setLimit(id, minutes) { const all = read(LIMITS, {}); if (minutes > 0) all[id] = minutes; else delete all[id]; write(LIMITS, all); },
    used: () => record().s + pending,
    add(seconds) {
      pending += seconds;
      if (pending >= 5) time.flush();
    },
    flush() {
      if (!pending) return;
      const all = read(TIME, {}), mine = record();
      all[profile()] = {...mine, s: mine.s + pending};
      pending = 0;
      write(TIME, all);
    },
    allowance: () => time.limit() > 0 ? time.limit() * 60 + record().bonus : Infinity,
    remaining: () => Math.max(0, time.allowance() - time.used()),
    exceeded: () => time.limit() > 0 && time.used() >= time.allowance(),
    grant(minutes) { time.flush(); const all = read(TIME, {}), mine = record(); all[profile()] = {...mine, bonus: mine.bonus + minutes * 60}; write(TIME, all); },
  };

  // Parent PIN. A salted hash keeps it off casual view; it is a family guard, not account security.
  const PIN = 'strand.parent.v1', UNLOCK_MS = 10 * 60000, MAX_TRIES = 5, LOCK_MS = 60000;
  let tries = 0, lockedUntil = 0;
  const bytes = text => new TextEncoder().encode(text);
  const hex = buffer => [...new Uint8Array(buffer)].map(b => b.toString(16).padStart(2, '0')).join('');
  const hash = async (salt, pin) => hex(await crypto.subtle.digest('SHA-256', bytes(salt + ':' + pin)));
  const validPin = pin => /^\d{4,8}$/.test(pin);
  const pin = {
    isSet: () => Boolean(read(PIN, null)?.hash),
    async set(value) {
      if (!validPin(value)) throw Error('Use 4 to 8 digits.');
      const salt = hex(crypto.getRandomValues(new Uint8Array(12)));
      write(PIN, {salt, hash: await hash(salt, value)});
      pin.unlockFor();
    },
    remove() { try { localStorage.removeItem(PIN); sessionStorage.removeItem(PIN); } catch {} },
    async verify(value) {
      if (Date.now() < lockedUntil) return false;
      const saved = read(PIN, null);
      if (!saved) return true;
      const ok = validPin(value) && await hash(saved.salt, value) === saved.hash;
      if (ok) { tries = 0; return true; }
      if (++tries >= MAX_TRIES) { tries = 0; lockedUntil = Date.now() + LOCK_MS; }
      return false;
    },
    lockedFor: () => Math.max(0, Math.ceil((lockedUntil - Date.now()) / 1000)),
    unlockFor() { try { sessionStorage.setItem(PIN, String(Date.now() + UNLOCK_MS)); } catch {} },
    unlocked() { try { return !pin.isSet() || Number(sessionStorage.getItem(PIN)) > Date.now(); } catch { return !pin.isSet(); } },
    lock() { try { sessionStorage.removeItem(PIN); } catch {} },
  };

  // Asks for the PIN in the app's dialog. Resolves true at once when no PIN is set or the parent unlocked recently.
  function ask({show, modal}, reason = 'Ask a parent to enter the PIN.') {
    if (pin.unlocked()) return Promise.resolve(true);
    return new Promise(resolve => {
      show('Parent check', '<form><p class="muted">' + reason + '</p><label>PIN<input name="pin" type="password" inputmode="numeric" autocomplete="off" maxlength="8" required></label>' +
        '<div class="actions"><button class="primary">Unlock</button></div><p class="err" role="alert"></p></form>');
      const form = modal.querySelector('form');
      let done = false;
      form.pin.focus();
      form.onsubmit = async e => {
        e.preventDefault();
        const ok = await pin.verify(form.pin.value.trim());
        if (ok) { done = true; pin.unlockFor(); modal.close(); return resolve(true); }
        form.pin.value = '';
        form.querySelector('.err').textContent = pin.lockedFor() ? 'Too many tries. Wait ' + pin.lockedFor() + ' seconds.' : 'That PIN isn’t right.';
      };
      modal.addEventListener('close', () => { if (!done) resolve(false); }, {once: true});
    });
  }

  // Device-wide choices a parent makes in Parent controls.
  const PREFS = 'strand.parent.prefs.v1';
  const prefs = {
    live: () => read(PREFS, {}).live !== false,
    setLive(on) { write(PREFS, {...read(PREFS, {}), live: Boolean(on)}); },
  };

  const LIMIT_CHOICES = [[0, 'No limit'], [30, '30 minutes'], [45, '45 minutes'], [60, '1 hour'], [90, '1½ hours'], [120, '2 hours']];
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));

  // The Parent controls dialog: PIN, daily limit per profile and a privacy reset.
  async function settings({show, modal, profiles, onChange}) {
    if (!await ask({show, modal}, 'Enter the parent PIN to open parent controls.')) return;
    const draw = (message = '') => {
      const limits = profiles().items.map(p => '<div class="row"><span>' + esc(p.name) + '</span><select data-care-limit="' + esc(p.id) + '" aria-label="Daily limit for ' + esc(p.name) + '">' +
        LIMIT_CHOICES.map(([m, label]) => '<option value="' + m + '"' + (time.limit(p.id) === m ? ' selected' : '') + '>' + label + '</option>').join('') + '</select></div>').join('');
      show('Parent controls',
        '<h3>Parent PIN</h3><p class="muted">' + (pin.isSet() ? 'A PIN guards Studio, the Library editor, profiles and these settings.' : 'Set a PIN so children can’t change the library, profiles or limits.') + '</p>' +
        '<form id="care-pin"><label>' + (pin.isSet() ? 'New PIN' : 'PIN') + ' (4 to 8 digits)<input name="pin" type="password" inputmode="numeric" autocomplete="off" maxlength="8" required></label>' +
        '<div class="actions"><button class="primary">' + (pin.isSet() ? 'Change PIN' : 'Set PIN') + '</button>' +
        (pin.isSet() ? '<button type="button" data-care="remove-pin">Remove PIN</button>' : '') + '</div></form>' +
        '<h3>Daily watch limit</h3><p class="muted">' + (pin.isSet() ? 'When time is up, a parent can add 15 minutes with the PIN.' : 'Set a PIN first, or a child could simply turn the limit off.') + '</p>' + limits +
        '<h3>Live streams</h3><label class="care-check"><input type="checkbox" data-care-live' + (prefs.live() ? ' checked' : '') + '> Show the Live now row on Discover</label>' +
        '<h3>Privacy</h3><div class="actions"><button type="button" data-care="clear">Clear watch history and resume points</button><button type="button" data-care="show-dead">Show hidden unavailable videos</button></div>' +
        '<p class="err" role="alert">' + esc(message) + '</p><p class="muted" role="status" id="care-status"></p>');
      const root = modal.querySelector('#body') || modal;
      root.querySelector('#care-pin').onsubmit = async e => {
        e.preventDefault();
        try { await pin.set(e.target.pin.value.trim()); draw(); } catch (err) { draw(err.message); }
      };
      root.querySelectorAll('[data-care-limit]').forEach(select => {
        select.disabled = !pin.isSet();
        select.onchange = () => { time.setLimit(select.dataset.careLimit, Number(select.value)); root.querySelector('#care-status').textContent = 'Saved.'; };
      });
      root.querySelector('[data-care-live]').onchange = e => { prefs.setLive(e.target.checked); onChange?.(); root.querySelector('#care-status').textContent = 'Saved.'; };
      root.querySelectorAll('[data-care]').forEach(button => button.onclick = () => {
        const what = button.dataset.care, status = root.querySelector('#care-status');
        if (what === 'remove-pin') { pin.remove(); return draw(); }
        if (what === 'clear') { resume.clearAll(); try { localStorage.removeItem('strand.recent.v1'); } catch {} onChange?.(); status.textContent = 'Cleared.'; }
        if (what === 'show-dead') { dead.clear(); onChange?.(); status.textContent = 'Unavailable videos will show again.'; }
      });
    };
    draw();
  }

  return {resume, later, dead, time, pin, prefs, ask, settings};
})();
